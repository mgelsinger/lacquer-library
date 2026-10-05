import { integer, sqliteTable, text, primaryKey } from 'drizzle-orm/sqlite-core';
export const inventory = sqliteTable('inventory', {
  ownerId:text('owner_id').notNull(),
  polishId:text('polish_id').notNull(),
  polishJson:text('polish_json').notNull(),
  photoKey:text('photo_key'),
  revision:integer('revision').notNull().default(0),
  notes:text('notes').notNull().default(''),
  wearCount:integer('wear_count').notNull().default(0),
  lastWorn:text('last_worn'),
  addedAt:text('added_at').notNull(),
}, t=>[primaryKey({columns:[t.ownerId,t.polishId]})]);

