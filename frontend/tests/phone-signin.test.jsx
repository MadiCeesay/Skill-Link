import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
const api = vi.fn();
vi.mock('../src/api/client', () => ({ api: (...args) => api(...args) }));
const { PhoneSignIn } = await import('../src/components/PhoneSignIn');
afterEach(() => { cleanup(); api.mockReset(); });

it('number, then SMS or WhatsApp, then the 6-digit code signs in', async () => {
  const onSignedIn = vi.fn();
  api.mockImplementation(async (path, { body }) => path.endsWith('/start')
    ? { sent: true, channel: body.channel, resendAfter: 60 }
    : { user: { role: 'CUSTOMER' }, accessToken: 'a', refreshToken: 'r' });
  render(<PhoneSignIn channels={['sms', 'whatsapp']} onSignedIn={onSignedIn} />);
  fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '701 2345' } });
  fireEvent.click(screen.getByRole('button', { name: /Continue/ }));
  fireEvent.click(screen.getByLabelText(/WhatsApp/));
  fireEvent.click(screen.getByRole('button', { name: /Send code/ }));
  await screen.findByLabelText('6-digit code');
  expect(api).toHaveBeenCalledWith('/auth/phone/start', { method: 'POST', body: { phoneNumber: '+2207012345', channel: 'whatsapp' } });
  expect(screen.getByText(/sent by WhatsApp/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '123456' } });
  await waitFor(() => expect(onSignedIn).toHaveBeenCalled());
  expect(api).toHaveBeenLastCalledWith('/auth/phone/verify', { method: 'POST', body: { phoneNumber: '+2207012345', code: '123456' } });
});

it('asks a new number for a name before creating the account', async () => {
  const onSignedIn = vi.fn();
  api.mockImplementation(async (path, { body }) => path.endsWith('/start') ? { sent: true, channel: 'sms' }
    : body.firstName ? { user: { role: 'CUSTOMER' } } : { needsProfile: true });
  render(<PhoneSignIn channels={['sms']} onSignedIn={onSignedIn} />);
  fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '7012345' } });
  fireEvent.click(screen.getByRole('button', { name: /Continue/ }));
  expect(screen.queryByLabelText(/WhatsApp/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Send code/ }));
  fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '654321' } });
  fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Awa' } });
  fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Touray' } });
  fireEvent.click(screen.getByRole('button', { name: /Create account/ }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith({ user: { role: 'CUSTOMER' } }, { isNew: true }));
});
