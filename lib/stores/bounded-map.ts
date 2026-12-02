/**
 * A `Map` that holds at most `maxSize` entries. Adding a new key to a full map
 * removes the oldest one (in insertion order). Overwriting an existing key keeps
 * its position, as in a plain `Map`, so iterating the map while writing to it
 * still ends.
 *
 * Keyv's default in-memory store is a plain `Map` that has no size limit and
 * removes an expired entry only when that key is read again.
 */
export class BoundedMap<K = unknown, V = unknown> extends Map<K, V> {
  constructor(private readonly maxSize: number) {
    super();
  }

  set(key: K, value: V): this {
    super.set(key, value);
    if (this.size > this.maxSize) {
      const oldestKey = this.keys().next().value as K;
      super.delete(oldestKey);
    }
    return this;
  }
}
