import client from './client';
import type { Job, Paginated, User } from '@/types';

export interface UserFilters {
  cursor?: string;
  paginationMode?: 'cursor';
  search?: string;
  isBlocked?: boolean;
  isVerified?: boolean;
  kycStatus?: string;
  walletStatus?: string;
  accountTypeStatus?: string;
  minRating?: number;
  location?: string;
  page?: number;
  limit?: number;
}

export const fetchUsers = async (filters: UserFilters, signal?: AbortSignal) => {
  const { data } = await client.get<{ success: true } & Paginated<User>>('/users', { params: filters, signal });
  return data;
};

export interface UserDetailResponse {
  historyPagination: Record<string, { hasMore: boolean; nextCursor: string | null }>;
  user: User;
  jobsPosted: Job[];
  jobsWorked: Job[];
  ratingsReceived: Array<{
    _id: string;
    score: number;
    comment: string;
    createdAt: string;
    ratedBy: { _id: string; name?: string; photoUrl?: string };
  }>;
}

export const fetchUserDetail = async (id: string, cursors: object = {}, signal?: AbortSignal) => {
  const { data } = await client.get<{ success: true } & UserDetailResponse>(`/users/${id}`, { params: cursors, signal });
  return data;
};

export const blockUser = async (id: string) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/block`);
  return data.user;
};

export const unblockUser = async (id: string) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/unblock`);
  return data.user;
};

export const deleteUser = async (id: string) => {
  const { data } = await client.delete<{ success: true; user: User }>(`/users/${id}`);
  return data.user;
};

export const verifyUser = async (id: string) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/verify`);
  return data.user;
};

export const approveKyc = async (id: string) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/kyc/approve`);
  return data.user;
};

export const rejectKyc = async ({ id, reason }: { id: string; reason?: string }) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/kyc/reject`, { reason });
  return data.user;
};

export const approveWallet = async (id: string) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/wallet/approve`);
  return data.user;
};

export const rejectWallet = async ({ id, reason }: { id: string; reason?: string }) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/wallet/reject`, { reason });
  return data.user;
};

export const approveAccountTypeChange = async (id: string) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/account-type/approve`);
  return data.user;
};

export const rejectAccountTypeChange = async ({ id, reason }: { id: string; reason?: string }) => {
  const { data } = await client.put<{ success: true; user: User }>(`/users/${id}/account-type/reject`, { reason });
  return data.user;
};
