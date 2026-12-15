// M12: a private student's hidden personal class (kind 'personal') next to the regular classes (kind 'class').
// Rows from before M12 carry no kind: they are regular classes.
export const isRegularClass = (c) => (c?.kind ?? 'class') === 'class';
// a personal class is listed under the student's name, marked as private
export const classLabel = (c, privateWord) => (c.kind === 'personal' ? `${c.title} · ${privateWord}` : c.title);
