"""Mini-casadu mit Beispieldaten für den Widget-Test: liefert die Timeline und protokolliert Aufrufe."""
import datetime, json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

done = set()
today = datetime.date.today()

def item(type, id, title, sub='', color='#6366f1', overdue=False, time=None, end=None):
    return dict(type=type, id=id, title=title, subtitle=sub, allDay=time is None, time=time, endTime=end, color=color, overdue=overdue, open='/')

def timeline():
    days = [
        ('Heute', 0, [
            item('event', 'e1', 'Ferien', color='#f59e0b'),
            item('chore', 'c1', 'Müll rausbringen', 'seit gestern überfällig · 2 P', overdue=True),
            item('todo', 't1', 'Paket abholen', 'seit 3 Tagen überfällig', '#1a73e8', True),
            item('todo', 't2', 'Blumen gießen', '', '#0d9488'),
            item('chore', 'c2', 'Bad putzen', '3 P'),
            item('event', 'e2', 'Elternabend', 'Grundschule', '#0ea5e9', time='18:00', end='19:30'),
            item('event', 'e3', 'Sport', '', '#22c55e', time='20:00', end='21:00'),
        ]),
        ('Morgen', 1, [
            item('event', 'e4', 'Zahnarzt', 'Hauptstraße 5', '#ef4444', time='09:00', end='09:30'),
            item('todo', 't3', 'Rechnung bezahlen', '', '#1a73e8'),
            item('todo', 't4', 'Geschenk kaufen', 'Familie', '#0d9488'),
        ]),
    ]
    out = [dict(date=str(today + datetime.timedelta(n)), label=l, items=[i for i in items if i['id'] not in done]) for l, n, items in days]
    return dict(today=str(today), overdue=sum(i['overdue'] for i in out[0]['items']), days=out)

class H(BaseHTTPRequestHandler):
    def reply(self, data):
        b = json.dumps(data).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path == '/api/push': return self.reply({'publicKey': os.environ.get('VAPID_PUBLIC', '')})
        self.reply(timeline() if self.path.startswith('/api/app/timeline') else {'ok': True, 'app': 'casadu'})
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if self.path == '/api/push/subscribe':
            open(os.environ['PUSH_SUB'], 'wb').write(body)
            return self.reply({'ok': True, 'id': 'abo1'})
        p = self.path.split('/')
        if p[-1] in ('done', 'complete'): done.add(p[-2])
        self.reply({'ok': True})
    def log_message(self, f, *a): print(f % a, flush=True)

HTTPServer(('0.0.0.0', int(sys.argv[1])), H).serve_forever()
