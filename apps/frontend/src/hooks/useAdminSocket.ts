import { useEffect, useState } from 'react';
import { getAdminSocket, type AdminSocket } from '../services/socket';
import { useAuth } from '../context/AuthContext';

/** Connects the shared admin socket while signed in and reports its connection state. */
export function useAdminSocket(): { socket: AdminSocket; connected: boolean } {
  const { status } = useAuth();
  const socket = getAdminSocket();
  const [connected, setConnected] = useState(socket.connected);

  useEffect(() => {
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    socket.on('connect', on);
    socket.on('disconnect', off);
    if (status === 'authenticated' && !socket.connected) socket.connect();
    return () => {
      socket.off('connect', on);
      socket.off('disconnect', off);
    };
  }, [socket, status]);

  return { socket, connected };
}
