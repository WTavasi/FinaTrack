import type { MailMessage } from '../../common/contracts/mail';
import type { RenderedMail } from './mail-transport';

// Plain text only: no links or images to track, nothing a phishing copy can borrow. Security
// emails never ask the reader to click or reply (§12).

const SIGN_OFF = '\n\nYou can ignore this email if it was not you; nothing changes without your code.\n— FinaTrack';

export function render(message: MailMessage): RenderedMail {
  switch (message.template) {
    case 'signup-code':
      return {
        to: message.to,
        subject: 'Your FinaTrack code',
        text: `Hi ${message.name},\n\nYour code to finish signing up is ${message.code}. It expires in 30 minutes.${SIGN_OFF}`,
      };
    case 'account-exists':
      return {
        to: message.to,
        subject: 'Someone tried to sign up with your email',
        text: `Someone tried to create a FinaTrack account with this email address, but you already have one.\n\nIf it was you, sign in instead.${SIGN_OFF}`,
      };
    case 'new-device':
      return {
        to: message.to,
        subject: 'New device signed in to FinaTrack',
        text: `Hi ${message.name},\n\n"${message.deviceName}" just signed in to your account. For the next 24 hours it cannot change your security settings. If this was not you, remove it from Security in the app on another device and change your password.\n— FinaTrack`,
      };
    case 'sign-in-locked':
      return {
        to: message.to,
        subject: 'Sign-in paused on your FinaTrack account',
        text: `Hi ${message.name},\n\nThere were several failed attempts to sign in to your account, so sign-in is paused for 15 minutes. If this was not you, your account is still safe: the attempts did not get in.\n— FinaTrack`,
      };
    case 'device-removed':
      return {
        to: message.to,
        subject: 'A device was removed from your FinaTrack account',
        text: `Hi ${message.name},\n\n"${message.deviceName}" was removed from your account and signed out. If this was not you, change your password and check Security in the app.\n— FinaTrack`,
      };
    case 'recovery-codes-changed':
      return {
        to: message.to,
        subject: 'New FinaTrack recovery codes',
        text: `Hi ${message.name},\n\nNew recovery codes were created for your account and the old ones no longer work. If this was not you, change your password and check Security in the app.\n— FinaTrack`,
      };
  }
}
