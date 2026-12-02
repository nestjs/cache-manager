import { BoundedMap } from '../../lib/stores/bounded-map.js';

describe('BoundedMap', () => {
  it('should remove the oldest entry when a new key is added to a full map', () => {
    const map = new BoundedMap<string, number>(2);
    map.set('a', 1).set('b', 2).set('c', 3);

    expect([...map.keys()]).toEqual(['b', 'c']);
  });

  it('should not remove anything when an existing key is overwritten', () => {
    const map = new BoundedMap<string, number>(2);
    map.set('a', 1).set('b', 2).set('a', 10);

    expect([...map.entries()]).toEqual([
      ['a', 10],
      ['b', 2],
    ]);
  });

  it('should finish iterating when every key is overwritten during iteration', () => {
    const map = new BoundedMap<string, number>(3);
    map.set('a', 1).set('b', 2).set('c', 3);

    let visited = 0;
    for (const [key, value] of map) {
      map.set(key, value + 1);
      visited++;
    }

    expect(visited).toBe(3);
    expect([...map.values()]).toEqual([2, 3, 4]);
  });
});
