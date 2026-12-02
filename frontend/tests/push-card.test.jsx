import { it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PushCard } from '../src/components/PushCard';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('asks iPhone users to add SkillLink to the Home Screen first', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { available: true, publicKey: 'BKey' } }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  render(<PushCard />);
  expect(await screen.findByText(/Add to Home Screen/)).toBeInTheDocument();
});

it('stays hidden when the server has notifications switched off', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { available: false, publicKey: null } }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  const { container } = render(<PushCard />);
  await new Promise((r) => setTimeout(r, 20));
  expect(container).toBeEmptyDOMElement();
});
