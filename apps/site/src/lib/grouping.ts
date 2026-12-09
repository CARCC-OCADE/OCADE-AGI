/** Miller's law: long lists show seven items at a time, then reveal the rest on request. */
export const GROUP_SIZE = 7;

export function firstGroup<T>(items: readonly T[], showAll: boolean, size: number = GROUP_SIZE): T[] {
  return showAll ? [...items] : items.slice(0, size);
}
