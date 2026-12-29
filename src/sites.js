// Domain routing and adapter registration are shared by filtering, checks and quick actions.
const sites={
    reddit:{label:'Reddit',host:'www.reddit.com',reader:redditReader,inspect:inspectReddit,keys:redditFilterKeys},
    bluesky:{label:'Bluesky',host:'bsky.app',reader:blueskyReader,inspect:inspectBluesky,keys:blueskyFilterKeys},
    inoreader:{label:'Inoreader',host:'www.inoreader.com',reader:inoreaderReader,inspect:inspectInoreader,keys:['exemptFeeds','blockedFeeds']},
    x:{label:'X',host:'x.com',reader:xReader,inspect:inspectX,keys:['blockedAccounts','allowedAccounts']}
};
const siteNames=Object.keys(sites);
function siteHost(host){
    if(host==='old.reddit.com')return 'reddit';
    if(host==='inoreader.com')return 'inoreader';
    return siteNames.find(site=>sites[site].host===host)||null;
}
