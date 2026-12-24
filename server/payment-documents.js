import PdfPrinter from 'pdfmake';
import fonts from 'pdfmake/build/vfs_fonts.js';
import { lockOperator, permits } from './authorization.js';
import { isUuid } from './subscriptions.js';

const printer = new PdfPrinter({
  Roboto: { normal: Buffer.from(fonts['Roboto-Regular.ttf'], 'base64'),
    bold: Buffer.from(fonts['Roboto-Medium.ttf'], 'base64') },
});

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
    const operation = row?.singleSessionId ? 'Ședință punctuală' : row?.conversionId ? 'Conversie abonament'
      : row?.adjustments.some(item => item.snapshot?.action === 'REPORT') ? 'Încasare în reconciliere'
      : payment.adjustment || row?.resolvedAdjustment ? 'Regularizare' : 'Încasare abonament';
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
