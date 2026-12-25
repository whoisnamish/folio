"""Fetches company logos for Market and Invest (each company's own site icon), into public/logos/nse."""
import concurrent.futures as cf, io, pathlib, urllib.request, sys
from PIL import Image
D = dict(x.split("=") for x in """RELIANCE=ril.com TCS=tcs.com HDFCBANK=hdfcbank.com ICICIBANK=icicibank.com INFY=infosys.com SBIN=onlinesbi.sbi BHARTIARTL=airtel.in ITC=itcportal.com LT=larsentoubro.com HINDUNILVR=hul.co.in KOTAKBANK=kotak.com AXISBANK=axisbank.com BAJFINANCE=bajajfinserv.in MARUTI=marutisuzuki.com SUNPHARMA=sunpharma.com TITAN=titancompany.in ASIANPAINT=asianpaints.com NESTLEIND=nestle.in ULTRACEMCO=ultratechcement.com WIPRO=wipro.com HCLTECH=hcltech.com TECHM=techmahindra.com ADANIENT=adanienterprises.com ADANIPORTS=adaniports.com NTPC=ntpc.co.in POWERGRID=powergrid.in ONGC=ongcindia.com COALINDIA=coalindia.in TATASTEEL=tatasteel.com JSWSTEEL=jsw.in HINDALCO=hindalco.com GRASIM=grasim.com DRREDDY=drreddys.com CIPLA=cipla.com DIVISLAB=divislabs.com APOLLOHOSP=apollohospitals.com BAJAJ-AUTO=bajajauto.com EICHERMOT=royalenfield.com HEROMOTOCO=heromotocorp.com M&M=mahindra.com TRENT=trentlimited.com BRITANNIA=britannia.co.in TATACONSUM=tataconsumer.com SBILIFE=sbilife.co.in HDFCLIFE=hdfclife.com BAJAJFINSV=bajajfinserv.in INDUSINDBK=indusind.com BEL=bel-india.in SHRIRAMFIN=shriramfinance.in JIOFIN=jfs.in ETERNAL=zomato.com TATAPOWER=tatapower.com IRCTC=irctc.co.in DMART=dmartindia.com PIDILITIND=pidilite.com DABUR=dabur.com GODREJCP=godrejcp.com HAVELLS=havells.com SIEMENS=siemens.com DLF=dlf.in VEDL=vedantalimited.com HAL=hal-india.co.in PNB=pnbindia.in BANKBARODA=bankofbaroda.in CANBK=canarabank.com IDEA=myvi.in YESBANK=yesbank.in INDIGO=goindigo.in NYKAA=nykaa.com PAYTM=paytm.com SWIGGY=swiggy.com LICI=licindia.in IOC=iocl.com BPCL=bharatpetroleum.in GAIL=gailonline.com TMPV=tatamotors.com TMCV=tatamotors.com IRFC=irfc.co.in RVNL=rvnl.org SUZLON=suzlon.com APOLLO=apollomicrosystems.com JPL=jio.com PERSISTENT=persistent.com TATACAP=tatacapital.com""".split())
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); ok = []
def one(kv):
    s, d = kv
    try:
        r = urllib.request.urlopen(urllib.request.Request(f"https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://www.{d}&size=128", headers={"User-Agent": "Mozilla/5.0"}), timeout=15).read()
        im = Image.open(io.BytesIO(r)).convert("RGBA")
        if im.width < 32: return s, im.width, False
        im.thumbnail((96, 96), Image.LANCZOS); im.save(out / f"{s.replace('&', 'and')}.png", optimize=True); return s, im.width, True
    except Exception as e: return s, str(e)[:40], False
with cf.ThreadPoolExecutor(8) as ex: res = list(ex.map(one, D.items()))
print("missing:", [(s, w) for s, w, k in res if not k]); print(len([1 for r in res if r[2]]), "logos"); print(" ".join(s for s, w, k in res if k and isinstance(w, int) and w < 64))
pathlib.Path(sys.argv[2]).write_text("/** Shares with a logo in public/logos/nse (made by scripts/share-logos.py). Logos belong to their companies. */\nexport const SHARE_LOGOS = new Set(" + repr([s for s, w, k in res if k]).replace("'", '"') + ");\n")
