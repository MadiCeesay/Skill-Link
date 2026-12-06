import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ArrowLeft, MessageSquareText, MessageCircle } from 'lucide-react';
import { Button, Field, ErrorNotice } from './ui';
import { api } from '../api/client';

const CHANNEL_NAMES = { sms: 'SMS', whatsapp: 'WhatsApp' };

// Sign in (or sign up) with a Gambian phone number and a 6-digit code sent by SMS or WhatsApp.
export function PhoneSignIn({ role = 'CUSTOMER', channels = ['sms'], onSignedIn }) {
  const [step, setStep] = useState('phone'),
    [channel, setChannel] = useState(channels[0] || 'sms'),
    [sentBy, setSentBy] = useState(null),
    [digits, setDigits] = useState(''),
    [code, setCode] = useState(''),
    [devCode, setDevCode] = useState(null),
    [demo, setDemo] = useState(false),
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
      const data = await api('/auth/phone/start', { method: 'POST', body: { phoneNumber, channel } });
      setSentBy(data.channel || channel);
      setDevCode(data.devCode || null);
      setDemo(!!data.demo);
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
          setError(null);
          setStep('channel');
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
          <small id="phone-digits-hint">We’ll send you a 6-digit code. No password needed.</small>
        </div>
        <Button type="submit" disabled={digits.length !== 7}>
          Continue
          <ArrowUpRight size={18} />
        </Button>
      </form>
    );

  if (step === 'channel')
    return (
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          sendCode();
        }}
      >
        <fieldset className="channel-options">
          <legend>
            How should we send your code to <strong>+220 {digits}</strong>?
          </legend>
          {channels.map((option) => (
            <label key={option} className={'channel-option' + (channel === option ? ' selected' : '')}>
              <input
                type="radio"
                name="channel"
                value={option}
                checked={channel === option}
                onChange={() => setChannel(option)}
              />
              {option === 'whatsapp' ? <MessageCircle size={20} /> : <MessageSquareText size={20} />}
              <span>
                <strong>{CHANNEL_NAMES[option]}</strong>
                <small>{option === 'whatsapp' ? 'Get the code in WhatsApp' : 'Get the code as a text message'}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {error && <ErrorNotice error={error} />}
        <Button type="submit" disabled={busy || resendIn > 0}>
          {busy ? 'Sending code…' : resendIn > 0 ? `Send code in ${resendIn}s` : 'Send code'}
          <ArrowUpRight size={18} />
        </Button>
        <button type="button" className="link-button small" onClick={() => { setStep('phone'); setError(null); }}>
          <ArrowLeft size={14} /> Change number
        </button>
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
          {devCode ? (
            <>Enter the 6-digit code for <strong>+220 {digits}</strong>, shown below.</>
          ) : (
            <>
              Enter the 6-digit code we sent by {CHANNEL_NAMES[sentBy] || 'SMS'} to <strong>+220 {digits}</strong>.
              {sentBy && sentBy !== channel && ` ${CHANNEL_NAMES[channel]} wasn’t available, so we sent it by ${CHANNEL_NAMES[sentBy]}.`}
            </>
          )}
        </p>
        {devCode && (
          <p className="notice" role="status">
            Your code is <strong>{devCode}</strong>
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
          <button type="button" className="link-button" onClick={() => { setStep('channel'); setError(null); }}>
            <ArrowLeft size={14} /> Back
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
