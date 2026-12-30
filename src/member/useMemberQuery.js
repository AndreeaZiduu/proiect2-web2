import { useEffect, useState } from 'react';
import { api } from '../studio/http.js';

export function useMemberQuery(path, revision = 0) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(
      data => { if (!controller.signal.aborted) setResult({ path, revision, data }); },
      error => { if (!controller.signal.aborted) setResult({ path, revision, error }); },
    );
    return () => controller.abort();
  }, [path, revision]);
  return result && result.path === path && (result.revision === revision || result.data) ? result : { pending: Boolean(path) };
}
