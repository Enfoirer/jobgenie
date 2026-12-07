'use client';
import { useEffect } from 'react';
import { ACCOUNT_EVENT, clearAccountStorage } from '@/lib/account/browser';

export default function AccountLifecycle({ userId }) {
  useEffect(() => {
    if (!userId) return;
    const receive = data => {
      if (data?.type !== 'deleted' || data.userId !== userId) return;
      for (const type of ['localStorage', 'sessionStorage']) { try { clearAccountStorage(window[type], userId); } catch { /* Optional storage. */ } }
      window.location.replace('/login?account=deleted');
    };
    let channel;
    try { channel = new BroadcastChannel(ACCOUNT_EVENT); channel.onmessage = event => receive(event.data); } catch { /* Storage events remain available in older browsers. */ }
    const storage = event => { if (event.key === ACCOUNT_EVENT) { try { receive(JSON.parse(event.newValue)); } catch { /* Ignore malformed storage data. */ } } };
    window.addEventListener('storage', storage);
    return () => { channel?.close(); window.removeEventListener('storage', storage); };
  }, [userId]);
  return null;
}
