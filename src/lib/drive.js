// Highlights: i video stanno su Google Drive, qui si usano solo gli ID (la stessa regola del database).
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

export const HIGHLIGHT_KINDS = { goal: '⚽ Gol', play: '✨ Giocata', save: '🧤 Parata' };

export const isDriveId = (id) => DRIVE_ID.test(String(id ?? ''));

const build = (id, path) => (isDriveId(id) ? `https://drive.google.com/${path.replace('{id}', id)}` : null);

export const driveEmbedUrl = (id) => build(id, 'file/d/{id}/preview');
export const driveFileUrl = (id) => build(id, 'file/d/{id}/view');
export const driveFolderUrl = (id) => build(id, 'drive/folders/{id}');
// Miniatura generata da Drive: si vede solo se il file è condiviso con "chiunque abbia il link" o con chi guarda.
export const driveThumbUrl = (id, width = 640) => (isDriveId(id) ? `https://drive.google.com/thumbnail?id=${id}&sz=w${width}` : null);

// Giocatori taggati, in forma piatta, da una riga di `highlights` con l'embed `players:highlight_players(player:profiles(...))`.
export const taggedPlayers = (highlight) => (highlight.players || []).map((x) => x.player).filter(Boolean);
