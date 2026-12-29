function fixture(sample){
    const row=(key,h,body,extra='',intro='')=>'<li data-index="'+key.slice(-2)+'" data-key="tweet-'+key+'"><div role="article" data-href="'+h+'" '+extra+'>'+
        '<a aria-hidden="true" href="'+h+'"></a>'+intro+'<article role="none"><div data-post-avatar><img alt="Avatar"></div>'+
        '<a href="/'+h.split('/')[1]+'">First Name</a><a href="'+h+'">2m</a>'+body+
        '<button lang="en">Like 23</button></article></div></li>';
    const h='/Reporter/status/9007199254740993123';
    const body='<div dir="auto" lang="th">ข่าว <span>new</span><br>🙂<button>Show more</button></div>'+
        '<a href="https://t.co/test"><img alt="Image"><div dir="auto">From outlet.example</div></a>'+
        '<a href="https://t.co/test"><div>Preview headline</div></a>'+
        '<a data-engagement-action href="'+h+'/photo/1"><img src="https://pbs.twimg.com/media/one" alt="Snow leopard"></a>'+
        '<div data-slot="embedded-tweet-frame" role="link" data-href="/Other/status/91"><article>'+
        '<a href="/Other">Someone</a><div dir="auto" lang="en">Quote only</div>'+
        '<img src="https://pbs.twimg.com/media/two" alt="River"></article></div>';
    const list=sample||'<ul data-virtualized><li data-index="0" data-key="leading-row"><button>New posts</button></li>'+
        row('9007199254740993123',h,body)+row('42','/Original/status/41','<video></video>','class="HiddenTweet"','<article role="none"><a href="/SharedBy">Retweeted</a></article>')+
        row('43','/Other/status/43',body,'class="HiddenAd"')+
        row('44','/Other/status/44',body,'style="display:none"')+
        '<li data-index="4" data-key="who-to-follow-1"><div role="article" data-href="/Bad/status/9">Suggest</div></li>'+
        '<li data-index="5" data-key="tweet-45"><div role="article" data-href="/Fake/status/45"><a href="/Fake">Fake</a><a aria-hidden="true" href="/Fake/status/45"></a></div></li></ul>';
    return '<!doctype html><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="img-src data:; media-src data:"><body id="synthetic">'+
        '<main><div role="tablist"><button role="tab" data-pinned-timeline="following" data-active aria-selected="true">Following</button>'+
        '<button role="tab" id="cpftSeparatedTweetsTab" aria-selected="false">Retweets</button></div>'+
        '<form data-composer><textarea>private draft</textarea></form><section aria-labelledby="label"><h2 id="label">Your Home Timeline</h2>'+
        '<div data-cpft-timeline="urt:home:following:latest">'+list+'</div></section></main><aside><article>Elsewhere</article></aside>';
}
module.exports=fixture;