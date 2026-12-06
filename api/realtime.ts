import { createRealtime, rawSql } from '@neon/realtime/server';
import { config } from './config';

export const realtime = createRealtime({
	secret: config.realtimeSecret,
	db: new URL(config.databaseUrl).pathname.slice(1) || 'neondb'
});

export type TodoStatus = 'todo' | 'doing' | 'done';

export interface Todo {
	id: string;
	title: string;
	status: TodoStatus;
	position: number;
	attachment_name: string | null;
	created_at: Date;
}

/** Every signed-in user (admin or traveler) may read the whole board. */
export const boardQuery = () =>
	rawSql<Todo>(
		'SELECT id, title, status, position, attachment_name, created_at FROM todo ORDER BY position, created_at'
	);
