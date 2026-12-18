import React from 'react';
import {ChevronDown, ChevronUp} from 'lucide-react';

/** Small translucent scroll jump buttons; only when the page can scroll. */
export const ScrollJumpButtons: React.FC = () => {
  const [state, setState] = React.useState({canUp: false, canDown: false});
  React.useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = document.scrollingElement;
        if (!el) return;
        const max = el.scrollHeight - el.clientHeight;
        setState({canUp: el.scrollTop > 320, canDown: max > 320 && el.scrollTop < max - 320});
      });
    };
    update();
    window.addEventListener('scroll', update, {passive: true});
    window.addEventListener('resize', update);
    const timer = window.setInterval(update, 1200);
    return () => { window.removeEventListener('scroll', update); window.removeEventListener('resize', update); window.clearInterval(timer); cancelAnimationFrame(raf); };
  }, []);
  if (!state.canUp && !state.canDown) return null;
  const jump = (top: boolean) => window.scrollTo({top: top ? 0 : document.documentElement.scrollHeight, behavior: 'smooth'});
  return (
    <div className="rf-scroll-jump" dir="rtl">
      {state.canUp && <button type="button" aria-label="رفتن به بالای صفحه" onClick={() => jump(true)}><ChevronUp className="h-4 w-4" /></button>}
      {state.canDown && <button type="button" aria-label="رفتن به پایین صفحه" onClick={() => jump(false)}><ChevronDown className="h-4 w-4" /></button>}
    </div>
  );
};
