import { X } from 'lucide-react';
import { chat as t } from '../../i18n/he';
import styles from './chat.module.css';

// The red X that closes the full-screen chat on a phone (hidden on a computer, where the chat is a page of its own).
export default function CloseChat({ onClose }) {
  if (!onClose) return null;
  return (
    <button type="button" className={styles.closeX} onClick={onClose} aria-label={t.close} title={t.close}>
      <X size={22} strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}
