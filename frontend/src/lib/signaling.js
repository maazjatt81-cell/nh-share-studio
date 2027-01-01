import { io } from 'socket.io-client';

// Socket connection. Reconnect automatic hai; room rejoin transfer.js mein hota hai.
export function openSocket(url) {
  return io(url, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
}

// Ack wala emit, timeout ke saath. Timeout par 'err_socket' error aata hai.
export function request(socket, event, payload, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('err_socket')), timeoutMs);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}
