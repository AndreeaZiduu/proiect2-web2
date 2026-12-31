import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../studio/http.js';

export function useInstructorQuery(path) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    const update = value => {
      if (!controller.signal.aborted) setResult({ path, revision, ...value });
    };
    api(path, { signal: controller.signal }).then(
      data => update({ data }),
      error => update({ error }),
    );
    return () => controller.abort();
  }, [path, revision]);

  const current = result?.path === path && result.revision === revision;
  return { ...(current ? result : { pending: Boolean(path) }), reload: () => setRevision(value => value + 1) };
}

export function instructorError(error, fallback) {
  if (error?.status >= 500) return fallback;
  return errorMessage(error, fallback);
}

export function ReadState({ result, loading, failure, children }) {
  if (result.pending) return <p className="empty" role="status">{loading}</p>;
  if (result.error) return <div className="inline-message error">
    <p role="alert">{instructorError(result.error, failure)}</p>
    <button className="button secondary" type="button" onClick={result.reload}>Încearcă din nou</button>
  </div>;
  return children;
}
