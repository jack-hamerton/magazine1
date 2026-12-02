export type MagazineUser = { id: string; name: string; email?: string; avatar?: string; accountType?: 'individual' | 'organization'; organizationName?: string; bio?: string; collectionId: string };
export type Story = { id: string; title: string; description: string; category: string; format: string; document: string; author: string; created: string; collectionId: string; expand?: { author: MagazineUser } };
export type Comment = { id: string; story: string; author: string; body: string; created: string; expand?: { author: MagazineUser } };
