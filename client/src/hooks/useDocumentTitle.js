import { useEffect } from 'react';

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · RepoLens` : 'RepoLens — GitHub Repository Analyzer';
  }, [title]);
}
