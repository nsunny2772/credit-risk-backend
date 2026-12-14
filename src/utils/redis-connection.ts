import type {
  RedisConnection,
  RedisConnectionInput,
} from "@src/types/job.types";

export const createRedisConnection = ({
  url,
  worker = false,
}: RedisConnectionInput): RedisConnection => {
  const address = new URL(url);
  if (!["redis:", "rediss:"].includes(address.protocol))
    throw new Error("Invalid Redis configuration");
  const db = address.pathname.slice(1);
  if (db && !/^\d+$/.test(db)) throw new Error("Invalid Redis database");
  return {
    host: address.hostname,
    port: Number(address.port || 6379),
    username: address.username
      ? decodeURIComponent(address.username)
      : undefined,
    password: address.password
      ? decodeURIComponent(address.password)
      : undefined,
    db: Number(db || 0),
    tls: address.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: worker ? null : 1,
    enableOfflineQueue: worker,
    connectTimeout: 5000,
    commandTimeout: worker ? undefined : 5000,
    retryStrategy: (times) => (worker ? Math.min(times * 500, 5000) : null),
  };
};
