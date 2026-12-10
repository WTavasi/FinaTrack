import type { MailMessage } from '../../common/contracts/mail';
import type { RenderedMail } from './mail-transport';

// Plain text only: no links or images to track, nothing a phishing copy can borrow. Security
// emails never ask the reader to click or reply (§12).

const SIGN_OFF = '\n\nYou can ignore this email if it was not you; nothing changes without your code.\n— Jamo';

export function render(message: MailMessage): RenderedMail {
  switch (message.template) {
    case 'signup-code':
      return {
        to: message.to,
        subject: 'Your Jamo code',
        text: `Hi ${message.name},\n\nYour code to finish signing up is ${message.code}. It expires in 30 minutes.${SIGN_OFF}`,
      };
    case 'account-exists':
      return {
        to: message.to,
        subject: 'Someone tried to sign up with your email',
        text: `Someone tried to create a Jamo account with this email address, but you already have one.\n\nIf it was you, sign in instead.${SIGN_OFF}`,
      };
    case 'new-device':
      return {
        to: message.to,
        subject: 'New device signed in to Jamo',
        text: `Hi ${message.name},\n\n"${message.deviceName}" just signed in to your account. For the next 24 hours it cannot change your security settings. If this was not you, remove it from Security in the app on another device and change your password.\n— Jamo`,
      };
    case 'sign-in-locked':
      return {
        to: message.to,
        subject: 'Sign-in paused on your Jamo account',
        text: `Hi ${message.name},\n\nThere were several failed attempts to sign in to your account, so sign-in is paused for 15 minutes. If this was not you, your account is still safe: the attempts did not get in.\n— Jamo`,
      };
    case 'device-removed':
      return {
        to: message.to,
        subject: 'A device was removed from your Jamo account',
        text: `Hi ${message.name},\n\n"${message.deviceName}" was removed from your account and signed out. If this was not you, change your password and check Security in the app.\n— Jamo`,
      };
    case 'recovery-codes-changed':
      return {
        to: message.to,
        subject: 'New Jamo recovery codes',
        text: `Hi ${message.name},\n\nNew recovery codes were created for your account and the old ones no longer work. If this was not you, change your password and check Security in the app.\n— Jamo`,
      };
    case 'recovery-code':
      return {
        to: message.to,
        subject: 'Your Jamo recovery code',
        text: `Hi ${message.name},\n\nYour code to reset your password is ${message.code}. It expires in 30 minutes. You will also need a code from your authenticator app.${SIGN_OFF}`,
      };
    case 'recovery-used':
      return {
        to: message.to,
        subject: 'Your Jamo account was recovered',
        text: `Hi ${message.name},\n\nYour account was recovered on "${message.deviceName}" ${
          message.method === 'recovery-code'
            ? 'with a recovery code and your password. A new authenticator replaced the old one'
            : message.method === 'email'
              ? 'with an emailed code and your authenticator. Your password was changed'
              : 'with your password, approved from another of your devices'
        }. For the next 24 hours that device cannot change your security settings. If this was not you, remove it from Security in the app on another device.\n— Jamo`,
      };
  }
}
