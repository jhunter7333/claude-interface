// The part of web-push the app uses (it ships no types).
declare module 'web-push' {
  interface Sub { endpoint: string; keys: { p256dh: string; auth: string } }
  const webpush: {
    generateVAPIDKeys(): { publicKey: string; privateKey: string };
    sendNotification(sub: Sub, payload: string, o: { TTL?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; vapidDetails: { subject: string; publicKey: string; privateKey: string } }): Promise<{ statusCode: number }>;
  };
  export default webpush;
}
