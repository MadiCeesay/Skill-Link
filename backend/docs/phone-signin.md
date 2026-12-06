# Phone sign-in

Customers and workers can sign in with their phone number instead of an email and password.

1. They enter their number (+220 and 7 digits) and tap **Send code**.
2. SkillLink texts a 6-digit code: "Your SkillLink code is 123456. It expires in 5 minutes."
3. They type the code. An existing account is signed in straight away. A new number is asked
   for a first and last name once, then a customer (or, from the worker sign-up page, a worker)
   account is created with no email or password.

Email and password sign-in keeps working as a second option.

## Turning it on

Codes go out through the SMS provider used for alerts:

```
SMS_PROVIDER=smsto
SMSTO_API_KEY=...        # from sms.to, entered on Render, never committed
SMSTO_SENDER_ID=SkillLink
```

While `SMS_PROVIDER=disabled`:
- in production the phone option is hidden and only email sign-in shows;
- locally (`NODE_ENV=development`) no SMS is sent and the code is shown on screen, for testing.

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
