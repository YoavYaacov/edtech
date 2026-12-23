import { Children, isValidElement, useMemo } from 'react';
import { parseYouTube } from './youtube';
import { useInlineVideoSlot } from './InlineVideo';

// An outside link. A link to a YouTube video opens a frame inside the page (see InlineVideo); any other address opens
// in a new tab as before. The real address stays on the link, so long-press, "copy link" and Ctrl/middle-click still work.
// Outside a place that can show the frame, a YouTube link opens in a new tab too.
export default function SmartLink({ href, title, children, className, ...rest }) {
  const video = useMemo(() => parseYouTube(href), [href]);
  const slot = useInlineVideoSlot();
  const inline = Boolean(video && slot);
  function onClick(e) {
    rest.onClick?.(e);
    if (!inline || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    slot.toggle({ video, title: title ?? textOf(children), href });
  }
  return (
    <a {...rest} className={className} href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}
      aria-expanded={inline ? slot.openHref === href : undefined}>{children}</a>
  );
}

// the visible words of the link, for the frame's title
function textOf(node) {
  return Children.toArray(node).map((c) => {
    if (typeof c === 'string' || typeof c === 'number') return String(c);
    if (isValidElement(c)) return textOf(c.props.children);
    return '';
  }).join('').trim();
}
