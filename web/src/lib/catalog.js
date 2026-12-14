// Bekannte Selfhosting-Dienste: Name, Icon (dashboardicons.com), übliche Subdomain, Protokoll und Port
export const CATALOG = [
  { name: 'Proxmox', icon: 'proxmox', subdomain: 'pve', scheme: 'https', port: 8006, description: 'Virtualisierung', access: 'admins' },
  { name: 'TrueNAS', icon: 'truenas-scale', subdomain: 'nas', scheme: 'https', port: 443, description: 'Speicher & Backups', access: 'admins' },
  { name: 'Synology', icon: 'synology', subdomain: 'nas', scheme: 'https', port: 5001, description: 'NAS', access: 'admins' },
  { name: 'Unraid', icon: 'unraid', subdomain: 'unraid', scheme: 'http', port: 80, description: 'NAS & Docker', access: 'admins' },
  { name: 'Home Assistant', icon: 'home-assistant', subdomain: 'ha', scheme: 'http', port: 8123, description: 'Smart Home', access: 'public' },
  { name: 'Jellyfin', icon: 'jellyfin', subdomain: 'jellyfin', scheme: 'http', port: 8096, description: 'Filme & Serien', access: 'members' },
  { name: 'Plex', icon: 'plex', subdomain: 'plex', scheme: 'http', port: 32400, description: 'Filme & Serien', access: 'members' },
  { name: 'Immich', icon: 'immich', subdomain: 'fotos', scheme: 'http', port: 2283, description: 'Fotos', access: 'members' },
  { name: 'Nextcloud', icon: 'nextcloud', subdomain: 'cloud', scheme: 'http', port: 80, description: 'Dateien', access: 'members' },
  { name: 'Paperless-ngx', icon: 'paperless-ngx', subdomain: 'paperless', scheme: 'http', port: 8000, description: 'Dokumente', access: 'members' },
  { name: 'Vaultwarden', icon: 'vaultwarden', subdomain: 'vault', scheme: 'http', port: 80, description: 'Passwörter', access: 'public' },
  { name: 'Pi-hole', icon: 'pi-hole', subdomain: 'pihole', scheme: 'http', port: 80, description: 'Werbeblocker', access: 'admins' },
  { name: 'AdGuard Home', icon: 'adguard-home', subdomain: 'adguard', scheme: 'http', port: 3000, description: 'Werbeblocker', access: 'admins' },
  { name: 'Portainer', icon: 'portainer', subdomain: 'portainer', scheme: 'https', port: 9443, description: 'Container', access: 'admins' },
  { name: 'Grafana', icon: 'grafana', subdomain: 'grafana', scheme: 'http', port: 3000, description: 'Dashboards', access: 'admins' },
  { name: 'Uptime Kuma', icon: 'uptime-kuma', subdomain: 'status', scheme: 'http', port: 3001, description: 'Überwachung', access: 'admins' },
  { name: 'UniFi', icon: 'unifi', subdomain: 'unifi', scheme: 'https', port: 8443, description: 'Netzwerk', access: 'admins' },
  { name: 'OPNsense', icon: 'opnsense', subdomain: 'firewall', scheme: 'https', port: 443, description: 'Firewall', access: 'admins' },
  { name: 'FRITZ!Box', icon: 'avm-fritzbox', subdomain: 'fritzbox', scheme: 'http', port: 80, description: 'Router', access: 'admins' },
  { name: 'Node-RED', icon: 'node-red', subdomain: 'nodered', scheme: 'http', port: 1880, description: 'Automationen', access: 'admins' },
  { name: 'Frigate', icon: 'frigate', subdomain: 'kameras', scheme: 'http', port: 5000, description: 'Kameras', access: 'admins' },
  { name: 'Audiobookshelf', icon: 'audiobookshelf', subdomain: 'hoerbuch', scheme: 'http', port: 13378, description: 'Hörbücher', access: 'members' },
];

export function targetFor(entry, host) {
  const defPort = entry.scheme === 'https' ? 443 : 80;
  return `${entry.scheme}://${host}${entry.port && entry.port !== defPort ? `:${entry.port}` : ''}`;
}
