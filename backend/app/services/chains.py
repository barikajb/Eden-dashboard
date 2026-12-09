"""Spot national chains, franchises and other big organizations so they never become leads.

Eden.xi sells to small, independent businesses. A Target store or a Great Clips franchise has a
corporate website it can't change, so pulling it only wastes call time (and audit CPU).

Signals, any one of which marks a place as large:
  - its website is on a known national brand / franchise / health-system domain
  - its website is a government or university site (.gov, .edu, .mil)
  - Google's primary type is inherently big (department store, supermarket, hospital, bank, ...)
  - its website is a store-locator page: a stores./locations./local. subdomain, or Yext tracking
  - the same website domain is used by CHAIN_DOMAIN_COUNT or more places (a chain's location pages)
  - a location-page URL (/locations/<city>, /stores/<id>, ...) on a business with many reviews
  - a review count no single small shop reaches (BIG_REVIEW_COUNT)
"""

import re
from collections import Counter
from collections.abc import Iterable
from urllib.parse import parse_qs, urlparse

CHAIN_DOMAIN_COUNT = 4
LOCATION_PAGE_REVIEWS = 300
BIG_REVIEW_COUNT = 4000

# Google Places primary types (snake_case) that are never small independents
BIG_TYPES = {
    "department_store", "supermarket", "grocery_store", "hypermarket", "warehouse_store", "wholesaler",
    "shopping_mall", "discount_store", "home_improvement_store", "hospital", "general_hospital", "university",
    "airport", "international_airport", "bank", "atm", "gas_station", "truck_stop", "casino", "amusement_park",
    "stadium", "arena", "convention_center", "courthouse", "city_hall", "local_government_office",
    "post_office", "police", "fire_station", "embassy", "military_base", "school_district", "public_school",
}

# Website hosts that many small businesses use as "their website": never treated as a chain
PLATFORM_DOMAINS = {
    "facebook.com", "fb.com", "instagram.com", "linktr.ee", "linkin.bio", "google.com", "business.site",
    "square.site", "squareup.com", "wixsite.com", "wix.com", "godaddysites.com", "weebly.com", "wordpress.com",
    "squarespace.com", "carrd.co", "yelp.com", "vagaro.com", "booksy.com", "mindbodyonline.com", "styleseat.com",
    "glossgenius.com", "fresha.com", "schedulicity.com", "toasttab.com", "doordash.com", "ubereats.com",
    "grubhub.com", "order.online", "linkedin.com", "tiktok.com", "x.com", "twitter.com", "youtube.com",
    "nextdoor.com", "yellowpages.com", "homeadvisor.com", "angi.com", "thumbtack.com", "houzz.com",
    "zillow.com", "realtor.com", "homes.com", "zocdoc.com", "healthgrades.com", "setmore.com", "calendly.com",
    "acuityscheduling.com", "as.me", "myshopify.com", "etsy.com", "ueniweb.com", "site123.me", "jimdosite.com",
    "webflow.io", "netlify.app", "vercel.app", "github.io", "blogspot.com", "tripod.com", "mystrikingly.com",
    "business.page", "hibu.com", "duda.co", "multiscreensite.com", "dudaone.com", "popmenu.com", "bentobox.com",
    "chownow.com", "clover.com", "slicelife.com", "menufy.com", "owner.com",
}

# National brands, franchises, health systems and big employers. Registrable domains.
BRAND_DOMAINS = {
    # big-box, department and grocery
    "walmart.com", "target.com", "costco.com", "samsclub.com", "bjs.com", "kroger.com", "publix.com", "aldi.us",
    "lidl.com", "wholefoodsmarket.com", "traderjoes.com", "segrocers.com", "winndixie.com", "sprouts.com",
    "freshmarket.com", "amazon.com", "kohls.com", "macys.com", "dillards.com", "jcpenney.com", "nordstrom.com",
    "belk.com", "rossstores.com", "tjmaxx.com", "marshalls.com", "homegoods.com", "burlington.com", "bestbuy.com",
    "staples.com", "officedepot.com", "homedepot.com", "lowes.com", "acehardware.com", "harborfreight.com",
    "tractorsupply.com", "petsmart.com", "petco.com", "michaels.com", "joann.com", "hobbylobby.com",
    "dollargeneral.com", "dollartree.com", "familydollar.com", "fivebelow.com", "biglots.com", "gamestop.com",
    "footlocker.com", "dickssportinggoods.com", "academy.com", "rei.com", "oldnavy.com", "gap.com", "hm.com",
    "zara.com", "apple.com", "att.com", "verizon.com", "t-mobile.com", "cricketwireless.com", "metrobyt-mobile.com",
    "boostmobile.com", "sherwin-williams.com", "roomstogo.com", "ashleyfurniture.com", "ashleyhomestore.com",
    "mattressfirm.com", "havertys.com", "ikea.com", "cvs.com", "walgreens.com", "riteaid.com", "ulta.com",
    "sephora.com", "bathandbodyworks.com", "victoriassecret.com", "kay.com", "zales.com", "jared.com",
    "pandora.net", "fanatics.com", "dickblick.com", "barnesandnoble.com", "guitarcenter.com", "ollies.us",
    "bedbathandbeyond.com", "worldmarket.com", "atthome.com", "athome.com", "containerstore.com", "williams-sonoma.com",
    "potterybarn.com", "crateandbarrel.com", "lovesac.com", "nike.com", "adidas.com", "underarmour.com",
    "lululemon.com", "americaneagle.com", "ae.com", "hollisterco.com", "abercrombie.com", "express.com",
    "forever21.com", "torrid.com", "lanebryant.com", "carters.com", "childrensplace.com", "claires.com",
    "spencersonline.com", "hottopic.com", "boxlunch.com", "journeys.com", "famousfootwear.com", "dsw.com",
    "skechers.com", "simon.com", "premiumoutlets.com", "tangeroutlet.com", "brookfieldproperties.com",
    "uhaul.com", "pods.com", "publicstorage.com", "extraspace.com", "cubesmart.com", "lifestorage.com",
    "theupsstore.com", "ups.com", "fedex.com", "usps.com", "goodwill.org", "salvationarmyusa.org",
    "visionworks.com", "lenscrafters.com", "americasbest.com", "pearlevision.com", "eyeglassworld.com",
    "warbyparker.com", "gnc.com", "vitaminshoppe.com", "sallybeauty.com", "partycity.com", "spirithalloween.com",
    # restaurants and convenience
    "mcdonalds.com", "bk.com", "burgerking.com", "wendys.com", "tacobell.com", "kfc.com", "subway.com",
    "chipotle.com", "panerabread.com", "starbucks.com", "dunkindonuts.com", "dunkin.com", "chick-fil-a.com",
    "popeyes.com", "dominos.com", "pizzahut.com", "papajohns.com", "littlecaesars.com", "marcos.com",
    "jerseymikes.com", "jimmyjohns.com", "firehousesubs.com", "wingstop.com", "buffalowildwings.com",
    "applebees.com", "chilis.com", "olivegarden.com", "redlobster.com", "outback.com", "texasroadhouse.com",
    "longhornsteakhouse.com", "crackerbarrel.com", "ihop.com", "dennys.com", "wafflehouse.com", "sonicdrivein.com",
    "arbys.com", "dairyqueen.com", "zaxbys.com", "raisingcanes.com", "wawa.com", "sheetz.com", "7-eleven.com",
    "circlek.com", "racetrac.com", "shell.us", "chevron.com", "exxon.com", "bp.com", "speedway.com",
    "fiveguys.com", "shakeshack.com", "whataburger.com", "culvers.com", "checkers.com", "rallys.com",
    "jackinthebox.com", "carlsjr.com", "hardees.com", "pandaexpress.com", "qdoba.com", "moes.com",
    "tijuanaflats.com", "pollotropical.com", "bostonmarket.com", "cinnabon.com", "auntieannes.com",
    "krispykreme.com", "tropicalsmoothiecafe.com", "smoothieking.com", "jamba.com", "crumblcookies.com",
    "insomniacookies.com", "baskinrobbins.com", "coldstonecreamery.com", "menchies.com", "redrobin.com",
    "tgifridays.com", "rubytuesday.com", "bobevans.com", "dennys.com", "hooters.com", "twinpeaksrestaurant.com",
    "bjsrestaurants.com", "cheesecakefactory.com", "pfchangs.com", "bonefishgrill.com", "carrabbas.com",
    "flemingssteakhouse.com", "mortons.com", "ruthschris.com", "capitalgrille.com", "thecapitalgrille.com",
    "seasons52.com", "yardhouse.com", "chuys.com", "outbacksteakhouse.com", "firstwatch.com", "perkinsrestaurants.com",
    "goldencorral.com", "sweettomatoes.com", "mellowmushroom.com", "pdq.com", "sbarro.com",
    "blazepizza.com", "modpizza.com", "pieology.com", "cava.com", "sweetgreen.com", "chopt.com", "noodles.com",
    "potbelly.com", "mcalistersdeli.com", "schlotzskys.com", "jasonsdeli.com", "newks.com", "zoeskitchen.com",
    "dutchbros.com", "timhortons.com", "peets.com", "caribou.com", "biggby.com", "scooterscoffee.com",
    "bahamabucks.com", "kona-ice.com", "hurricanewings.com",
    "wingzone.com", "beefobradys.com", "miller-alehouse.com", "millersalehouse.com", 
    # hotels
    "marriott.com", "hilton.com", "ihg.com", "hyatt.com", "wyndhamhotels.com", "choicehotels.com", "bestwestern.com",
    "motel6.com", "redroof.com", "laquinta.com", "extendedstayamerica.com", "radissonhotels.com", "sonesta.com",
    "omnihotels.com", "loewshotels.com", "fourseasons.com", "ritzcarlton.com", "airbnb.com", "vrbo.com",
    # banks, insurance, finance, tax
    "chase.com", "bankofamerica.com", "wellsfargo.com", "truist.com", "pnc.com", "regions.com", "td.com",
    "tdbank.com", "citi.com", "citibank.com", "usbank.com", "53.com", "fifththird.com", "capitalone.com",
    "suntrust.com", "bbva.com", "bmo.com", "keybank.com", "huntington.com", "ally.com", "synchrony.com",
    "navyfederal.org", "suncoastcreditunion.com", "mygenfcu.org", "gtefinancial.org", "seacoastbank.com",
    "centerstatebank.com", "valley.com", "bankunited.com", "citizensbank.com", "santanderbank.com",
    "statefarm.com", "allstate.com", "farmers.com", "geico.com", "progressive.com", "libertymutual.com",
    "nationwide.com", "aaa.com", "edwardjones.com", "ameriprise.com", "raymondjames.com",
    "morganstanley.com", "merrilledge.com", "ml.com", "schwab.com", "fidelity.com", "vanguard.com",
    "hrblock.com", "jacksonhewitt.com", "libertytax.com", "westernunion.com", "moneygram.com", "advanceamerica.net",
    "checkintocash.com", "acecashexpress.com", "onemainfinancial.com", "worldacceptance.com", "regionalfinance.com",
    # auto
    "jiffylube.com", "vioc.com", "valvoline.com", "firestonecompleteautocare.com", "goodyear.com",
    "goodyearautoservice.com", "pepboys.com", "meineke.com", "midas.com", "maaco.com", "christianbrothersauto.com",
    "take5.com", "take5oilchange.com", "autozone.com", "oreillyauto.com", "advanceautoparts.com", "napaonline.com",
    "napaautocare.com", "discounttire.com", "carmax.com", "carvana.com", "enterprise.com", "hertz.com", "avis.com",
    "budget.com", "nationalcar.com", "alamo.com", "safelite.com", "monro.com", "tirekingdom.com", "tiresplus.com",
    "brakesplus.com", "ntb.com", "mavistire.com", "caliber.com", "gerbercollision.com", "crashchampions.com",
    "servicekingcollision.com", "autonation.com", "lithia.com", "driveway.com", "penskeautomotive.com",
    "sonicautomotive.com", "echopark.com", "group1auto.com", "asburyauto.com", "hendrickcars.com",
    "mistercarwash.com", "tidalwaveautospa.com", "zipscarwash.com", "whistleexpresscarwash.com",
    "quickquack.com", "aamco.com", "cottmantransmission.com", "grease-monkey.com",
    "kwik-kar.com", "precisiontune.com", "batteriesplus.com", "rentacenter.com", "aarons.com",
    # beauty, fitness, health franchises
    "greatclips.com", "supercuts.com", "sportclips.com", "fantasticsams.com", "costcutters.com", "smartstyle.com",
    "europeanwaxcenter.com", "waxingthecity.com", "massageenvy.com", "handandstone.com", "elementsmassage.com",
    "drybar.com", "regissalons.com", "planetfitness.com", "lafitness.com",
    "anytimefitness.com", "orangetheory.com", "orangetheoryfitness.com", "24hourfitness.com", "crunch.com",
    "goldsgym.com", "equinox.com", "lifetime.life", "f45training.com", "puregym.com", "ymca.org", "ymca.net",
    "snapfitness.com", "clubpilates.com", "purebarre.com", "yogasix.com", "stretchlab.com",
    "corepoweryoga.com", "solidcore.co", "burnbootcamp.com", "9round.com", "titleboxingclub.com", "ufcgym.com",
    "eosfitness.com", "chuzefitness.com", "youfit.com", "blinkfitness.com", "hotworx.net", "restore.com",
    "tanrepublic.com", "palmbeachtan.com", "ideal-image.com", "idealimage.com", "laseraway.com",
    "milanlaser.com", "sola-salons.com", "solasalonstudios.com", "phenixsalonsuites.com", 
    "aspendental.com", "coastdental.com", "brightnow.com", "westerndental.com", "gentledental.com",
    "heartland.com", "mysagedental.com", "sagedental.com", "smiledirectclub.com", "dentalcarealliance.com",
    "1stchoicedentalcare.com", "smilesincluded.com", "adc-fl.com", 
    "clearchoice.com", "affordabledentures.com", "monarchdental.com", "pacificdentalservices.com",
    "mydentalcare.com", "smilebrands.com", "mortensonfamilydental.com", "dentalworks.com", "midwest-dental.com",
    "emergencydental.com", 
    "baycare.org", "adventhealth.com", "tgh.org", "hcafloridahealthcare.com", "hcahealthcare.com",
    "hcahealthcare.com", "mayoclinic.org", "moffitt.org", "orlandohealth.com", "jhah.com", "chsli.org",
    "tfhc.org", "suncoastchc.org", "bayfrontstpete.com", "stjosephs.org", "mortonplant.org",
    "patientfirst.com", "fastmed.com", "carespot.com", "medexpress.com", "minuteclinic.com", "velocityurgentcare.com",
    "afcurgentcare.com", "nextcare.com", "concentra.com", "citymd.com", "gohealthuc.com", "mdnow.com",
    "questdiagnostics.com", "labcorp.com", "lifelinescreening.com", "davita.com", "fmcna.com", "fresenius.com",
    "athletico.com", "selectphysicaltherapy.com", "atipt.com", "brooksrehab.org", "ivyrehab.com",
    "upstreamrehab.com", "benchmarkpt.com", "lifestancehealth.com", "thejoint.com", 
    "banfield.com", "vcahospitals.com", "bluepearlvet.com", "thrivepetcare.com", "vetco.com",
    "petsuitesofamerica.com", "camp-bow-wow.com", "campbowwow.com", "dogtopia.com", "hounds-town.com",
    "kumon.com", "mathnasium.com", "sylvanlearning.com", "huntingtonhelps.com", "kindercare.com",
    "goddardschool.com", "primroseschools.com", "brighthorizons.com", "childrenofamerica.com", "tutortime.com",
    "childtime.com", "lightbridgeacademy.com", "thelearningexperience.com", "kiddieacademy.com",
    "codeninjas.com", "schoolofrock.com", "goldfishswimschool.com", "britishswimschool.com", "safesplash.com",
    "abcswim.com", "huntington.com",
    # home services franchises and national service brands
    "mrrooter.com", "rotorooter.com", "servpro.com", "mrhandyman.com", "onehourheatandair.com",
    "benjaminfranklinplumbing.com", "mrelectric.com", "mollymaid.com", "merrymaids.com", "chemdry.com",
    "stanleysteemer.com", "terminix.com", "orkin.com", "truly-nolen.com", "trulynolen.com", "arrowexterminators.com",
    "rollins.com", "twomenandatruck.com", "collegehunkshaulingjunk.com", "1800gotjunk.com", "junkking.com",
    "mrappliance.com", "glassdoctor.com", "aireserv.com", "mosquitojoe.com", "mosquitosquad.com", "lawndoctor.com",
    "trugreen.com", "weedman.com", "brightview.com", "davey.com", "certapro.com", "fivestarpainting.com",
    "sherwin.com", "bathfitter.com", "rebath.com", "kitchentuneup.com", "dreammaker-remodel.com",
    "budgetblinds.com", "puroclean.com", "pauldavis.com",
    "belfor.com", "rainbowintl.com", "911restoration.com", "sears.com", "searshomeservices.com", 
    "adt.com", "vivint.com", "brinkshome.com", "spectrum.com", "spectrum.net", "xfinity.com", "comcast.com",
    "frontier.com", "centurylink.com", "dish.com", "directv.com", "duke-energy.com", "tecoenergy.com",
    "fpl.com", "wastemanagement.com", "wm.com", "republicservices.com", "carrier.com", "trane.com", "lennox.com",
    "rheem.com", "generac.com", "tesla.com", "sunrun.com", "sunpower.com", "freedomforever.com", 
    "leaffilter.com", "renewalbyandersen.com", "windowworld.com", "pella.com", "andersenwindows.com",
    "floorandecor.com", "lumberliquidators.com", "llflooring.com", "empirehome.com",
    "50floor.com", "carpetone.com", "abbeycarpet.com", "shawfloors.com",
    # real estate brands, title, property managers
    "kw.com", "kellerwilliams.com", "coldwellbankerhomes.com", "coldwellbanker.com", "century21.com", "remax.com",
    "compass.com", "sothebysrealty.com", "exprealty.com", "redfin.com", "bhhs.com", "bhgre.com", "era.com",
    "realtyonegroup.com", "opendoor.com", "offerpad.com", "invitationhomes.com", "progressresidential.com",
    "amh.com", "mainstreetrenewal.com", "greystar.com", "camdenliving.com", "maac.com", "equityapartments.com",
    "avaloncommunities.com", "bozzuto.com", "liveatlantic.com", "cortland.com", "fnf.com", "firstam.com",
    "oldrepublictitle.com", "stewart.com", "rocketmortgage.com", "rocket.com", "loandepot.com", "uwm.com",
    "guildmortgage.com", "movement.com", "fairwayindependentmc.com", "crosscountrymortgage.com",
    # professional and staffing
    "roberthalf.com", "adecco.com", "manpower.com", "kellyservices.com", "expresspros.com", "randstadusa.com",
    "aerotek.com", "spherion.com", "laborready.com", "peopleready.com", "deloitte.com", "pwc.com", "ey.com",
    "kpmg.com", "kpmg.us", "accenture.com", "morganandmorgan.com", "forthepeople.com", 
    "fedexoffice.com", "kinkos.com", "officedepotofficemax.com", "minuteman.com", "sirspeedy.com",
    "allegramarketingprint.com", "signarama.com", "fastsigns.com", "kwikkopy.com", "postnet.com",
    "dignitymemorial.com", "sci-corp.com",
}

_LOCATOR_SUBDOMAINS = ("stores.", "store.", "locations.", "location.", "local.", "locator.", "find.", "branches.",
                       "branch.", "offices.", "restaurants.", "clinics.", "hotels.", "dealers.")
_LOCATION_PATH = re.compile(
    r"/(stores?|locations?|store-?locator|find-a-(store|location)|branch(es)?|offices?|clinics?|centers?"
    r"|dentist-office|dental-office|restaurants?|hotels?|gyms?|clubs?|studios?|salons?|shops?|dealers?)"
    r"/[^/?#]+"
)
_BIG_SUFFIXES = (".gov", ".edu", ".mil", ".k12.fl.us")


def registrable_domain(host: str) -> str:
    """example.co -> example.co, www2.hm.com -> hm.com (US-style TLDs only, which is all this tool pulls)."""
    host = host.lower().strip(".")
    parts = host.split(".")
    if len(parts) >= 3 and parts[-2] in ("co", "com", "org", "net") and len(parts[-1]) == 2:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:])


def _host(url: str | None) -> str:
    if not url:
        return ""
    if "://" not in url:
        url = "http://" + url
    try:
        return (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""


def chain_key(url: str | None) -> str | None:
    """Domain used to spot one website shared by many places; None for shared platforms (Facebook, Wix...)."""
    host = _host(url)
    if not host:
        return None
    domain = registrable_domain(host)
    if domain in PLATFORM_DOMAINS or host in PLATFORM_DOMAINS:
        return None
    return domain


def domain_counts(urls: Iterable[str | None]) -> Counter:
    return Counter(k for k in (chain_key(u) for u in urls) if k)


def large_business_reason(
    *,
    website_url: str | None,
    primary_type: str | None,
    review_count: int | None,
    counts: Counter | None = None,
) -> str | None:
    """Why this place is a chain / big organization, or None if it looks like a small business."""
    reviews = review_count or 0
    if primary_type and primary_type.lower() in BIG_TYPES:
        return f"Large business type ({primary_type.replace('_', ' ')})"
    host = _host(website_url)
    domain = registrable_domain(host) if host else ""
    if domain in BRAND_DOMAINS:
        return f"National brand or franchise ({domain})"
    if host.endswith(_BIG_SUFFIXES):
        return f"Government or institution site ({domain})"
    if reviews >= BIG_REVIEW_COUNT:
        return f"{reviews:,} Google reviews"
    if not host:
        return None
    if domain in PLATFORM_DOMAINS:
        return None
    if host.startswith(_LOCATOR_SUBDOMAINS):
        return f"Chain store-locator page ({host})"

    url = website_url if "://" in website_url else "http://" + website_url
    parsed = urlparse(url)
    query = {k.lower(): " ".join(v).lower() for k, v in parse_qs(parsed.query).items()}
    if "y_source" in query or "yext" in query.get("utm_source", "") or "yext" in query.get("utm_medium", ""):
        return "Chain listing (managed by Yext)"
    if counts is not None and counts.get(domain, 0) >= CHAIN_DOMAIN_COUNT:
        return f"Chain: {counts[domain]} locations share {domain}"
    if _LOCATION_PATH.search(parsed.path.lower()) and reviews >= LOCATION_PAGE_REVIEWS:
        return "Multi-location chain (location page website)"
    return None
