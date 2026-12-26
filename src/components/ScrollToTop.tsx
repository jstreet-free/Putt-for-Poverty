import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// A new page opens at its top, where the notices are. Back and Forward keep
// the browser's own position, and links to a section (#...) go to it.
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  useEffect(() => {
    if (how !== 'POP' && !hash) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return null;
}
