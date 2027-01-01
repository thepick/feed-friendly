// Build-time CSS and the route helper supplied by the content script bundle.
declare const redditCSS: string
declare function siteFor(hostname: string, path: string): string | null

interface RedditGridSettings {
    maxNumOfColumns: number
    minColumnWidth: number
    maxColumnWidth: number
    maxContWidth: number
    nativeOrder?: boolean
    autoHideRSidebar?: boolean
    autoHideRSidebarFeedPages?: boolean
}
interface RedditGridSlot {
    node: HTMLElement
    parent: HTMLElement
    id: string
    top?: number
    height: number
    contentHeight?: number
    column: number | null
}
