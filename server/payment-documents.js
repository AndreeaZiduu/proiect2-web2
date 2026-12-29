import PdfPrinter from 'pdfmake';
import fonts from 'pdfmake/build/vfs_fonts.js';
import { lockOperator, permits } from './authorization.js';
import { isUuid } from './subscriptions.js';

const printer = new PdfPrinter({
  Roboto: { normal: Buffer.from(fonts['Roboto-Regular.ttf'], 'base64'),
    bold: Buffer.from(fonts['Roboto-Medium.ttf'], 'base64') },
});

function receiptOperation({ singleSessionId, conversionId, reconciliation, regularization }) {
  if (singleSessionId) return 'Ședință punctuală';
  if (conversionId) return 'Conversie abonament';
  if (reconciliation) return 'Încasare în reconciliere';
  if (regularization) return 'Regularizare';
  return 'Încasare abonament';
}

function pagination(query) {
  function positive(value, fallback) {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new Error('INVALID_REQUEST');
    }
    return Number(value);
  }
  if (Object.keys(query).some(key => key !== 'page' && key !== 'limit')) throw new Error('INVALID_REQUEST');
  const limit = positive(query.limit, 20);
  const offset = (positive(query.page, 1) - 1) * limit;
  if (limit > 100 || !Number.isSafeInteger(offset)) throw new Error('INVALID_REQUEST');
  return { limit, offset };
}

export async function listOwnFinancialDocuments(db, context, query) {
  if (!permits(context, ['MEMBER'])) throw new Error('ACCESS_DENIED');
  const { limit, offset } = pagination(query);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const rows = await tx.$queryRaw`
      SELECT * FROM (
        SELECT f.id, f.amount, f.currency, f."occurredAt", f."singleSessionId", f."conversionId",
          EXISTS (SELECT 1 FROM "FinancialAdjustment" a WHERE a."originalEntryId" = f.id
            AND a.snapshot->>'action' = 'REPORT') AS reconciliation,
          EXISTS (SELECT 1 FROM "FinancialAdjustment" a WHERE a."settlementId" = f.id) AS regularization
        FROM "FinancialEntry" f
        LEFT JOIN "Subscription" s ON s.id = f."subscriptionId"
        LEFT JOIN "SingleSessionPurchase" p ON p.id = f."singleSessionId"
        LEFT JOIN "Reservation" r ON r.id = p."reservationId"
        WHERE f.kind = 'COLLECTION' AND COALESCE(s."accountId", r."memberId") = ${context.accountId}::uuid
        UNION ALL
        SELECT t.id, t.amount, t.currency, t."occurredAt", NULL::uuid, NULL::uuid, false, true
        FROM "RegularizationSettlement" t
        JOIN "FinancialAdjustment" a ON a.id = t."adjustmentId"
        JOIN "Subscription" s ON s.id = a."subscriptionId"
        WHERE t.kind = 'COLLECTION' AND s."accountId" = ${context.accountId}::uuid
      ) receipts
      ORDER BY "occurredAt" DESC, id ASC LIMIT ${limit + 1} OFFSET ${offset}`;
    return { documents: rows.slice(0, limit).map(row => ({
      id: row.id, occurredAt: row.occurredAt, operation: receiptOperation(row), amount: row.amount.toFixed(2), currency: row.currency,
    })), hasMore: rows.length > limit };
  }, { isolationLevel: 'RepeatableRead' });
}

async function receipt(db, context, id) {
  if (!isUuid(id)) throw new Error('INVALID_REQUEST');
  if (!permits(context, ['MANAGER', 'RECEPTIONIST', 'MEMBER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const row = await tx.financialEntry.findUnique({ where: { id }, include: {
      subscription: { include: { account: { select: { id: true, email: true } } } },
      singleSession: { include: { reservation: { include: { member: { select: { id: true, email: true } } } } } },
      adjustments: { select: { snapshot: true } }, resolvedAdjustment: true,
    } });
    const payment = row ?? await tx.regularizationSettlement.findUnique({ where: { id },
      include: { adjustment: { include: { subscription: { include: { account: { select: { id: true, email: true } } } } } } } });
    const member = row?.subscription?.account ?? row?.singleSession?.reservation.member ??
      payment?.adjustment?.subscription?.account;
    if (payment?.kind !== 'COLLECTION' || !member ||
        (context.activeRole === 'MEMBER' && context.accountId !== member.id)) throw new Error('NOT_FOUND');
    const operation = receiptOperation({
      singleSessionId: row?.singleSessionId, conversionId: row?.conversionId,
      reconciliation: row?.adjustments.some(item => item.snapshot?.action === 'REPORT'),
      regularization: payment.adjustment || row?.resolvedAdjustment,
    });
    return { member: member.email, id, amount: payment.amount.toFixed(2), currency: payment.currency,
      occurredAt: payment.occurredAt, operation };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function paymentPdf(db, context, id) {
  const item = await receipt(db, context, id);
  const date = new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'medium' }).format(item.occurredAt);
  const pdf = printer.createPdfKitDocument({
    info: { title: 'Chitanță demonstrativă ' + item.id, author: 'AMA Pilates', creationDate: item.occurredAt },
    defaultStyle: { font: 'Roboto', fontSize: 11 },
    content: [
      { text: 'Chitanță demonstrativă', fontSize: 20, bold: true, margin: [0, 0, 0, 16] },
      'Emitent: AMA Pilates',
      'Identificator: ' + item.id,
      'Membru: ' + item.member,
      'Data încasării: ' + date,
      'Operațiune: ' + item.operation,
      { text: 'Suma: ' + item.amount + ' ' + item.currency, bold: true, margin: [0, 8, 0, 12] },
      'Document academic fără statut fiscal.',
    ],
  });
  const buffer = await new Promise((resolve, reject) => {
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.once('end', () => resolve(Buffer.concat(chunks)));
    pdf.once('error', reject);
    pdf.end();
  });
  return { buffer, filename: 'receipt-' + item.id + '.pdf' };
}
