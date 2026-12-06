# Phone sign-in

Customers and workers can sign in with their phone number instead of an email and password.

1. They enter their number (+220 and 7 digits) and tap **Continue**.
2. They choose **SMS** or **WhatsApp** and tap **Send code**.
3. They type the 6-digit code. An existing account is signed in straight away. A new number is asked
   for a first and last name once, then a customer (or, from the worker sign-up page, a worker)
   account is created with no email or password.

Email and password sign-in keeps working as a second option.

## Turning it on

There are two ways to send codes. Set them on Render; never commit the keys.

**SMS and WhatsApp (Twilio Verify)** — recommended:

```
PHONE_CODE_PROVIDER=twilio
TWILIO_ACCOUNT_SID=AC...          # Twilio Console → Account info
TWILIO_AUTH_TOKEN=...             # Twilio Console → Account info
TWILIO_VERIFY_SERVICE_SID=VA...   # Twilio Console → Verify → Services → Create
```

In the Verify service, turn on the SMS and WhatsApp channels. WhatsApp needs your own
WhatsApp sender (a WhatsApp Business number registered in Twilio, which needs Meta business
verification). Until that is done, Twilio sends WhatsApp requests by SMS instead, and the
app tells the person it came by SMS.

Twilio creates and checks the codes itself; SkillLink never sees them. A Twilio trial account
only sends to numbers you have verified in the Twilio Console.

**SMS only (SMS.to)**, using the same provider as SMS alerts:

```
PHONE_CODE_PROVIDER=sms
SMS_PROVIDER=smsto
SMSTO_API_KEY=...
SMSTO_SENDER_ID=SkillLink
```

With neither set up:
- in production the phone option is hidden and only email sign-in shows;
- locally (`NODE_ENV=development`) both SMS and WhatsApp can be chosen, nothing is sent, and the
  code is shown on screen, for testing.

## Limits and safety

| Rule | Value |
| --- | --- |
| Code length | 6 digits, from a secure random generator |
| Code lifetime | 5 minutes, single use |
| Wrong tries per code | 5, then a new code is needed |
| Wait between codes for one number | 60 seconds |
| Codes per number per hour | 5 |

Only a keyed hash of each code is stored (`phonecodes` collection), and records are deleted an
hour after they expire. Asking for a new code cancels the previous one.

## Database change

Email is now optional, so the old unique `email_1` index is replaced at startup by
`email_unique_when_set`, which is unique only for accounts that have an email.

## Demo numbers (live site without an SMS account)

To show phone sign-in on the live site before an SMS account is connected, list a few demo
numbers on Render:

```
PHONE_DEMO_NUMBERS=+2207000001,+2207000002
```

The **Phone number / Email** switch then appears for everyone, but only these numbers can get a
code, and it is shown on screen ("Demo number, no message sent"). Any other number is refused
with "Phone sign-in is in demo mode…". Demo mode switches off by itself once Twilio or SMS.to
is connected.
