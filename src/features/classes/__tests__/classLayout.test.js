import { describe, expect, it } from 'vitest';
import { CARD_KEYS, dropKey, isDefaultOrder, moveKey, orderCards } from '../classLayout';

describe('class page card order (C4)', () => {
  it('no saved order: the default order', () => {
    expect(orderCards(null)).toEqual(CARD_KEYS);
    expect(orderCards(undefined, ['assignments', 'board'])).toEqual(['assignments', 'board']);
  });
  it('saved keys first, the rest after in the default order; unknown and repeated keys are ignored', () => {
    expect(orderCards(['files', 'nope', 'board', 'files'])).toEqual(['files', 'board', 'assignments', 'progress', 'links', 'students']);
    expect(orderCards(['students', 'links'], ['assignments', 'board', 'progress', 'links', 'files'])).toEqual(['links', 'assignments', 'board', 'progress', 'files']);
    expect(orderCards('not an array')).toEqual(CARD_KEYS);
  });
  it('move and drop stay inside the list', () => {
    expect(moveKey(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveKey(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(dropKey(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(dropKey(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(isDefaultOrder(CARD_KEYS)).toBe(true);
    expect(isDefaultOrder(moveKey(CARD_KEYS, 'board', -1))).toBe(false);
  });
});
