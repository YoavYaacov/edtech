import { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MessagesSquare, UsersRound } from 'lucide-react';
import HueAvatar, { hueFor } from '../../components/ui/HueAvatar';
import { chat as t } from '../../i18n/he';
import CloseChat from './CloseChat';
import { PushBell } from './PushControls';
import styles from './chat.module.css';

// The chat's one header. It stays in place while the screens under it change (the list, a conversation), so moving
// around the chat feels like one place: only the name, the picture and the colour change, with a short cross-fade.
// head: { mode: 'list' | 'conv', kind?: 'class' | 'direct', seed?, title, sub? }
// An open conversation puts its own menu into the header through ChatChrome.slot.
export const ChatChrome = createContext(null);
export const useChatChrome = () => useContext(ChatChrome);

export const LIST_HUE = 262;
export const headHue = (head) => (head.mode === 'conv' && head.kind ? hueFor(head.seed ?? head.title) : LIST_HUE);

export default function ChatHeader({ head, base, onClose, slotRef = null, children = null }) {
  const conv = head.mode === 'conv';
  const avatar = conv && head.kind === 'class' ? <HueAvatar seed={head.seed} icon={UsersRound} shape="tile" size={38} />
    : conv && head.kind === 'direct' ? <HueAvatar seed={head.seed} name={head.title} size={38} />
      : <HueAvatar hue={LIST_HUE} icon={MessagesSquare} shape="tile" size={38} />;
  return (
    <header className={`hued ${styles.head}`} style={{ '--h': headHue(head) }} data-mode={head.mode}>
      {conv && base && <Link to={base} className={styles.backLink} aria-label={t.back} title={t.back}><ArrowRight size={20} aria-hidden="true" /></Link>}
      <span key={`a-${head.kind ?? 'list'}-${head.seed ?? ''}`} className={styles.headSwap}>{avatar}</span>
      <div key={`t-${head.title}`} className={`${styles.convTitles} ${styles.headSwap}`}>
        <h1 className={styles.convTitle}>{head.title}</h1>
        {head.sub && <p className={styles.convSub}>{head.sub}</p>}
      </div>
      {children}
      {slotRef && <div ref={slotRef} className={styles.headSlot} />}
      {!conv && slotRef && <PushBell />}
      <CloseChat onClose={onClose} />
    </header>
  );
}
