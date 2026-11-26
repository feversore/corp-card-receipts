import {sqliteTable,text} from 'drizzle-orm/sqlite-core';
export const claimLock=sqliteTable('claim_lock',{
  month:text('month').primaryKey(),
  job:text('job').notNull()
});
