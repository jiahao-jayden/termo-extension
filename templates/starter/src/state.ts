let count = 0;

export function getCount(): number {
  return count;
}

export function incrementCount(): number {
  count += 1;
  return count;
}
