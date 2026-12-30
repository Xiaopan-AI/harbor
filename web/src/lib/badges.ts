// Directory listings that link back to us. Add one line per badge; height is unified in CSS.
export const BADGES = [
  { href: 'https://another.directory/tools/harbr-one', src: 'https://another.directory/badges/listed-light.svg', alt: 'Listed on Another Directory', width: 214, height: 48 },
  { href: 'https://www.producthunt.com/products/harbr-one?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-harbr-one', src: 'https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1381551&theme=neutral&t=1798161830142', alt: 'harbr.one - A quiet place for your backups. | Product Hunt', width: 250, height: 54 },
  { href: 'https://launchfree.io/listings/harbr-one.html', src: 'https://launchfree.io/badge-light.svg', alt: 'Listed on The Runway - LaunchFree.io', width: 250, height: 56 },
  { href: 'https://peerpush.com/p/harbrone', src: 'https://peerpush.com/p/harbrone/badge.png', alt: 'harbr.one on PeerPush', width: 230, height: 65 },
];

/** Where the badge images come from: the only other sites any page may load images from, signed in or not. */
export const BADGE_IMAGES = [...new Set(BADGES.map((b) => new URL(b.src).origin))].join(' ');
