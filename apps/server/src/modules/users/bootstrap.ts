import type { Config } from '../../config';
import type { Db } from '../../db/client';

/** Owned by the "users" module: creates the first owner from INITIAL_OWNER_* env on an empty database. */
export async function bootstrapInitialOwner(_db: Db, _config: Config): Promise<void> {}
