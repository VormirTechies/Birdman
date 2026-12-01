import { StrictMode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';
import ProfilePage from './page';

vi.mock('@/lib/firebase/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('./_components/ChangePasswordForm', () => ({ ChangePasswordForm: () => null }));
vi.mock('./_components/CreateUserDialog', () => ({
  CreateUserDialog: ({ onCreated }: { onCreated: () => void }) => (
    <button onClick={onCreated}>Simulate user created</button>
  ),
}));

it('loads users once in Strict Mode and refreshes once after a user is created', async () => {
  const fetchUsers = vi.mocked(authenticatedFetch);
  const user = { id: 'qa-user', name: 'QA New User', email: 'qa@example.invalid', avatarUrl: null, createdAt: '2026-12-01T00:00:00.000Z' };
  fetchUsers.mockResolvedValueOnce(Response.json({ users: [] }))
    .mockResolvedValueOnce(Response.json({ users: [user] }));

  const view = render(<StrictMode><ProfilePage /></StrictMode>);
  await screen.findAllByText('No users found');
  expect(fetchUsers).toHaveBeenCalledOnce();
  expect(fetchUsers).toHaveBeenCalledWith('/api/admin/users', expect.objectContaining({ cache: 'no-store' }));

  fireEvent.click(screen.getByRole('button', { name: 'Simulate user created' }));
  await screen.findAllByText(user.name);
  expect(fetchUsers).toHaveBeenCalledTimes(2);

  const signal = fetchUsers.mock.calls[1][1]?.signal;
  view.unmount();
  expect(signal?.aborted).toBe(true);
});
