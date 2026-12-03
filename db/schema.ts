import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const rooms = sqliteTable('story_rooms', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  keyHash: text('key_hash').notNull(),
  revision: integer('revision').notNull(),
  document: text('document').notNull()
});

export const peers = sqliteTable('story_peers', {
  room: text('room').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  client: text('client').notNull(),
  name: text('name').notNull(),
  seen: integer('seen').notNull()
}, table => [primaryKey({ columns: [table.room, table.client] })]);
