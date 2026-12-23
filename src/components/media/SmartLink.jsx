import { Children, isValidElement, useMemo, useRef, useState } from 'react';
import { parseYouTube } from './youtube';
import VideoDialog from './VideoDialog';

// An outside link. A link to a YouTube video plays in a window inside the app (Yoav 23.12); any other address opens
// in a new tab as before. The real address stays on the link, so long-press, "copy link" and Ctrl/middle-click still work.
export default function SmartLink({ href, title, children, className, ...rest }) {
  const video = useMemo(() => parseYouTube(href), [href]);
  const [open, setOpen] = useState(false);
  const anchor = useRef(null);
  function onClick(e) {
    rest.onClick?.(e);
    if (!video || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setOpen(true);
  }
  function close() {
    setOpen(false);
    anchor.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <a ref={anchor} {...rest} className={className} href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>{children}</a>
      {open && <VideoDialog video={video} title={title ?? textOf(children)} onClose={close} />}
    </>
  );
}

// the visible words of the link, for the window's title
function textOf(node) {
  return Children.toArray(node).map((c) => {
    if (typeof c === 'string' || typeof c === 'number') return String(c);
    if (isValidElement(c)) return textOf(c.props.children);
    return '';
  }).join('').trim();
}
