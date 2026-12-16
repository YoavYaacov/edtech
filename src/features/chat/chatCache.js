// What the chat last showed, kept in this tab's memory only (never in storage), so moving between the list and a
// conversation, or opening the chat again, draws at once from the last copy while a fresh one loads behind it.
// Keys start with the signed-in user's id, so one user never sees another's copy.
const lists = new Map();
const convs = new Map();
const MAX_CONVS = 20;

export const getList = (key) => (key ? lists.get(key) ?? null : null);
export const setList = (key, chats) => { if (key) lists.set(key, chats); };

export const getConv = (key) => (key ? convs.get(key) ?? null : null);
export function setConv(key, value) {
  if (!key) return;
  convs.delete(key); convs.set(key, value);
  if (convs.size > MAX_CONVS) convs.delete(convs.keys().next().value);
}

export function clearChatCache() { lists.clear(); convs.clear(); }
