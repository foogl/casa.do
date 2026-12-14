# Listet Klassen, Oberklasse und Methoden einer .dex-Datei (für die APK-Prüfung im Build).
import struct,sys
d=open(sys.argv[1],'rb').read()
def u32(o):return struct.unpack_from('<I',d,o)[0]
def uleb(o):
    r=0;s=0
    while True:
        b=d[o];o+=1;r|=(b&0x7f)<<s;s+=7
        if b<0x80:return r,o
def string(i):
    off=u32(u32(0x3c)+4*i); _,o=uleb(off); e=d.index(b'\0',o); return d[o:e].decode('utf8','replace')
sid=u32(0x3c); tid=u32(0x44); pid=u32(0x4c); mid=u32(0x5c); cn=u32(0x60); co=u32(0x64)
def typ(i): return string(u32(tid+4*i))
def meth(i):
    cls,proto,name=struct.unpack_from('<HHI',d,mid+8*i); return typ(cls)+'->'+string(name)
for c in range(cn):
    b=co+32*c; ci=u32(b)
    name=typ(ci)
    if not any(k in name for k in sys.argv[2:]): continue
    sup=u32(b+8); ifs=u32(b+12); data=u32(b+24)
    print('CLASS',name,'super',typ(sup) if sup!=0xffffffff else None)
    if ifs:
        n=u32(ifs); print('  implements',[typ(struct.unpack_from('<H',d,ifs+4+2*k)[0]) for k in range(n)])
    if not data: print('  no class data');continue
    o=data; sf,o=uleb(o); inf,o=uleb(o); dm,o=uleb(o); vm,o=uleb(o)
    for _ in range(sf+inf): _,o=uleb(o);_,o=uleb(o)
    for kind,n in (('direct',dm),('virtual',vm)):
        idx=0
        for _ in range(n):
            x,o=uleb(o); idx+=x; _,o=uleb(o); _,o=uleb(o); print('  ',kind,meth(idx))
