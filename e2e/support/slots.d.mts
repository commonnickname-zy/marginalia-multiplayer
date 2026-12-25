export const SLOT_COUNT: number;
export const EXPIRED_TOKEN: string;
export function tokenFor(label: string): string;
export function slotToken(slot: number): string;
export function seedSql(now?: Date): string;
