import {sqliteTable,text,integer,primaryKey} from 'drizzle-orm/sqlite-core';
export const claimLock=sqliteTable('claim_lock',{
  month:text('month').primaryKey(),
  job:text('job').notNull()
});

export const approvedDevice=sqliteTable('approved_device',{code:text('code').primaryKey(),label:text('label').notNull()});

export const webReceiptState=sqliteTable('web_receipt_state',{
  owner:text('owner').notNull(), kind:text('kind').notNull(), id:text('id').notNull(),
  revision:integer('revision').notNull(), data:text('data').notNull()
}, t=>[primaryKey({columns:[t.owner,t.kind,t.id]})]);
