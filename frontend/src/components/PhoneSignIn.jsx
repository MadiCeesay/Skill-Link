import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ArrowLeft } from 'lucide-react';
import { Button, Field, ErrorNotice } from './ui';
import { api } from '../api/client';

// Sign in (or sign up) with a Gambian phone number and a 6-digit code sent by SMS.
export function PhoneSignIn({ role = 'CUSTOMER', onSignedIn }) {
  const [step, setStep] = useState('phone'),
    [digits, setDigits] = useState(''),
    [code, setCode] = useState(''),
    [devCode, setDevCode] = useState(null),
    [resendIn, setResendIn] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    codeRef = useRef(null);
  const phoneNumber = '+220' + digits;

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);
  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);

  async function run(task) {
    setError(null);
    setBusy(true);
    try {
      await task();
    } catch (err) {
      if (err?.details?.retryAfter) setResendIn(err.details.retryAfter);
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  const sendCode = () =>
    run(async () => {
      const data = await api('/auth/phone/start', { method: 'POST', body: { phoneNumber } });
      setDevCode(data.devCode || null);
      setResendIn(data.resendAfter || 60);
      setCode('');
      setStep('code');
    });
  const verify = (extra = {}, value = code) =>
    run(async () => {
      const data = await api('/auth/phone/verify', {
        method: 'POST',
        body: { phoneNumber, code: value, ...extra },
      });
      if (data.needsProfile) setStep('profile');
      else onSignedIn(data, { isNew: !!extra.firstName });
    });

  if (step === 'phone')
    return (
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          sendCode();
        }}
      >
        <div className="field">
          <label htmlFor="phone-digits">Phone number</label>
          <div className="phone-input">
            <span aria-hidden="true">+220</span>
            <input
              id="phone-digits"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="700 0000"
              required
              pattern="[0-9]{7}"
              maxLength={7}
              value={digits}
              aria-describedby="phone-digits-hint"
              onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
          </div>
          <small id="phone-digits-hint">We’ll text you a 6-digit code. No password needed.</small>
        </div>
        {error && <ErrorNotice error={error} />}
        <Button type="submit" disabled={busy || digits.length !== 7 || resendIn > 0}>
          {busy ? 'Sending code…' : resendIn > 0 ? `Send code in ${resendIn}s` : 'Send code'}
          <ArrowUpRight size={18} />
        </Button>
      </form>
    );

  if (step === 'code')
    return (
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
      >
        <p className="muted">
          Enter the 6-digit code we sent to <strong>+220 {digits}</strong>.
        </p>
        {devCode && (
          <p className="notice" role="status">
            Test mode, no SMS sent. Your code is <strong>{devCode}</strong>.
          </p>
        )}
        <div className="field">
          <label htmlFor="phone-code">6-digit code</label>
          <input
            id="phone-code"
            ref={codeRef}
            className="code-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => {
              const value = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(value);
              if (value.length === 6 && !busy) verify({}, value);
            }}
          />
        </div>
        {error && <ErrorNotice error={error} />}
        <Button type="submit" disabled={busy || code.length !== 6}>
          {busy ? 'Checking…' : 'Continue'}
          <ArrowUpRight size={18} />
        </Button>
        <div className="phone-actions small">
          <button type="button" className="link-button" onClick={() => { setStep('phone'); setError(null); }}>
            <ArrowLeft size={14} /> Change number
          </button>
          <button type="button" className="link-button" disabled={busy || resendIn > 0} onClick={sendCode}>
            {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
          </button>
        </div>
      </form>
    );

  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        verify({ firstName: values.firstName, lastName: values.lastName, role });
      }}
    >
      <p className="muted">
        Welcome to SkillLink. Tell us your name to finish creating your{' '}
        {role === 'WORKER' ? 'professional' : 'customer'} account.
      </p>
      <div className="two-grid">
        <Field label="First name" name="firstName" autoComplete="given-name" required maxLength={80} />
        <Field label="Last name" name="lastName" autoComplete="family-name" required maxLength={80} />
      </div>
      {error && <ErrorNotice error={error} />}
      <Button type="submit" disabled={busy}>
        {busy ? 'Creating your account…' : 'Create account'}
        <ArrowUpRight size={18} />
      </Button>
    </form>
  );
}
