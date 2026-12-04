import React, { useState } from 'react';
import { showToast } from '../components/Common/Toast';
import { useApp } from '../Context/AppContext';
import { MAX_ACCOUNTS, useAuth } from '../Context/AuthContext';
import { AccountSwitcherModal } from '../modal/accountSwitcherModal';
import type { AuthUser } from '../services/authApi';

/**
 * Switching between the accounts saved on this phone (Home: long press on the avatar), adding
 * one (Profile → Add account) and logging out of one (Profile, My account). Render `switcher`
 * once on the screen that opens it.
 */
export const useAccountSwitcher = () => {
  const { setCurrentScreen, closePlayer } = useApp();
  const { user, accounts, switchAccount, startAddAccount, logout, logoutAccounts: logoutMany } = useAuth();
  const [visible, setVisible] = useState(false);

  const name = user?.name || 'this account';

  /** The Log out confirm text: with other accounts saved, only this one is logged out. */
  const logoutMessage =
    accounts.length > 1
      ? `Log out of ${name}? Your other accounts stay on this phone.`
      : 'Are you sure you want to log out of Suno?';

  // Log out of this account only (Profile and My account): the story stops, then the next saved
  // account is active (back on Profile, so nobody stays on a page showing someone else's
  // details), or with none left the app goes to Login.
  // `doneMessage` (Deactivate / Delete account): said instead of "Logged out".
  const logoutCurrent = (doneMessage?: string) => {
    const leaving = name;
    closePlayer();
    void logout().then((next) => {
      if (!next) {
        showToast(doneMessage ?? 'Logged out', 'success');
        return;
      }
      showToast(
        `${doneMessage ?? `Logged out of ${leaving}.`} Now using ${next.name}.`,
        'success',
      );
      setCurrentScreen('Profile');
    });
  };

  // Security → Login activity: several accounts at once. The one in use among them: the story
  // stops, then the next saved account is active (back on Profile) or, with none left, Login.
  const logoutAccounts = (ids: number[]) => {
    const activeLeaves = user !== null && ids.includes(user.id);
    if (activeLeaves) closePlayer();
    const count = ids.length;
    const done = count === 1 ? 'Logged out of 1 account.' : `Logged out of ${count} accounts.`;
    return logoutMany(ids).then((next) => {
      // The one in use stays, or none is left (the app goes to Login by itself).
      if (!activeLeaves || !next) {
        showToast(done, 'success');
        return;
      }
      showToast(`${done} Now using ${next.name}.`, 'success');
      setCurrentScreen('Profile');
    });
  };

  // Another saved account, no password: its own voices, stories and settings load (AppContext).
  const switchTo = (account: AuthUser) => {
    setVisible(false);
    if (account.id === user?.id) return;
    closePlayer();
    void switchAccount(account.id).then(() => showToast(`Switched to ${account.name}`, 'success'));
  };

  // Login opens with this account still in; the one logged in there joins the list.
  const addAccount = () => {
    setVisible(false);
    if (!startAddAccount()) {
      showToast(`Up to ${MAX_ACCOUNTS} accounts. Log out of one first.`, 'error');
      return;
    }
    setCurrentScreen('Login');
  };

  const switcher = (
    <AccountSwitcherModal
      visible={visible}
      accounts={accounts}
      currentId={user?.id ?? null}
      onSelect={switchTo}
      onAddAccount={addAccount}
      onClose={() => setVisible(false)}
    />
  );

  return {
    openSwitcher: () => setVisible(true),
    addAccount,
    switcher,
    logoutCurrent,
    logoutAccounts,
    logoutMessage,
  };
};
