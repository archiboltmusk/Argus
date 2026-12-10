sub init()
    m.tokens = ArgusGetTokens()
    m.bg = m.top.findNode("bgCanvas")
    m.bg.color = m.tokens.colors.bgCanvas
    m.header = m.top.findNode("headerTitle")
    m.header.color = m.tokens.colors.accentAmber
    m.watchlistBadge = m.top.findNode("watchlistBadge")
    m.status = m.top.findNode("statusLabel")
    m.rowList = m.top.findNode("mediaRowList")
    m.video = m.top.findNode("videoPlayer")

    m.heroTitle = m.top.findNode("heroTitle")
    m.heroDesc = m.top.findNode("heroDesc")
    m.heroMetaLabel = m.top.findNode("heroMetaLabel")
    m.heroPoster = m.top.findNode("heroPoster")
    m.heroPlayBg = m.top.findNode("heroPlayBg")
    m.heroPlayLabel = m.top.findNode("heroPlayLabel")
    m.heroWatchlistBg = m.top.findNode("heroWatchlistBg")
    m.heroWatchlistLabel = m.top.findNode("heroWatchlistLabel")

    m.playerHud = m.top.findNode("playerHud")
    m.playerHudTitle = m.top.findNode("playerHudTitle")
    m.playerHudStatus = m.top.findNode("playerHudStatus")

    m.watchlist = {}
    m.inHero = true
    m.heroFocusedBtn = 0
    m.isPaused = false
    m.autoPlayNextEpisode = true
    m.currentRowIndex = -1
    m.currentItemIndex = -1
    m.mirrorUrls = []
    m.mirrorIndex = 0
    m.heroItem = {
        id: "demo-bbb",
        title: "Big Buck Bunny",
        description: "A giant rabbit with a heart bigger than himself faces three bullying rodents in this open-source animated classic.",
        url: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
        streamFormat: "mp4",
        hdPosterUrl: "https://peach.blender.org/wp-content/uploads/title_anouncement.jpg?x11217"
    }

    m.rowList.observeField("rowItemSelected", "onRowItemSelected")
    m.video.observeField("state", "onVideoStateChanged")
    loadCatalog()
    updateHeroUi()
end sub

sub loadCatalog()
    content = CreateObject("roSGNode", "ContentNode")

    cwRow = content.createChild("ContentNode")
    cwRow.title = "Continue Watching"
    cwSample = cwRow.createChild("ContentNode")
    cwSample.id = "demo-bbb"
    cwSample.title = "42% · Big Buck Bunny"
    cwSample.url = "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
    cwSample.streamFormat = "mp4"

    moviesRow = content.createChild("ContentNode")
    moviesRow.title = "Top 10 Movies"
    sample = moviesRow.createChild("ContentNode")
    sample.id = "demo-bbb"
    sample.title = "#1 · Big Buck Bunny (Demo)"
    sample.url = "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
    sample.streamFormat = "mp4"

    seriesRow = content.createChild("ContentNode")
    seriesRow.title = "Top 10 Series"
    sample2 = seriesRow.createChild("ContentNode")
    sample2.id = "demo-sintel"
    sample2.title = "#1 · Sintel (Demo)"
    sample2.url = "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4"
    sample2.streamFormat = "mp4"

    m.rowList.content = content
    m.status.text = "Argus TV · D-pad + OK to play"
end sub

sub updateHeroUi()
    m.heroTitle.text = m.heroItem.title
    m.heroDesc.text = m.heroItem.description
    if m.heroItem.hdPosterUrl <> invalid and m.heroItem.hdPosterUrl <> ""
        m.heroPoster.uri = m.heroItem.hdPosterUrl
    end if

    inWl = m.watchlist.doesExist(m.heroItem.id)
    if inWl
        m.heroWatchlistLabel.text = "✓ In Watchlist"
    else
        m.heroWatchlistLabel.text = "+ Watchlist"
    end if
    m.watchlistBadge.text = "Watchlist (" + m.watchlist.count().toStr() + ")"

    if m.inHero and m.heroFocusedBtn = 0
        m.heroPlayBg.color = m.tokens.colors.accentAmber
        m.heroPlayLabel.color = m.tokens.colors.bgCanvas
    else
        m.heroPlayBg.color = m.tokens.colors.textPrimary
        m.heroPlayLabel.color = m.tokens.colors.bgCanvas
    end if

    if m.inHero and m.heroFocusedBtn = 1
        m.heroWatchlistBg.color = m.tokens.colors.accentAmber
        m.heroWatchlistLabel.color = m.tokens.colors.bgCanvas
    else
        m.heroWatchlistBg.color = m.tokens.colors.bgGlassPill
        if inWl
            m.heroWatchlistLabel.color = m.tokens.colors.accentAmber
        else
            m.heroWatchlistLabel.color = m.tokens.colors.textPrimary
        end if
    end if
end sub

sub startPlayback(contentNode as Object)
    if contentNode = invalid or contentNode.url = "" then return
    m.video.content = contentNode
    m.video.visible = true
    m.video.control = "play"
    m.isPaused = false
    m.playerHudTitle.text = contentNode.title
    m.playerHudStatus.text = "Playing"
    m.playerHud.visible = true
    m.video.setFocus(true)
end sub

sub onRowItemSelected()
    idx = m.rowList.rowItemSelected
    m.currentRowIndex = idx[0]
    m.currentItemIndex = idx[1]
    row = m.rowList.content.getChild(idx[0])
    item = row.getChild(idx[1])
    m.mirrorUrls = []
    m.mirrorIndex = 0
    if item.hasField("mirrors") and item.mirrors <> invalid
        m.mirrorUrls = item.mirrors
    end if
    startPlayback(item)
end sub

sub onVideoStateChanged()
    vState = m.video.state
    if vState = "finished"
        if m.autoPlayNextEpisode and m.currentRowIndex >= 0 and m.rowList.content <> invalid
            row = m.rowList.content.getChild(m.currentRowIndex)
            if row <> invalid and (m.currentItemIndex + 1) < row.getChildCount()
                m.currentItemIndex = m.currentItemIndex + 1
                nextItem = row.getChild(m.currentItemIndex)
                startPlayback(nextItem)
                return
            end if
        end if
        m.video.control = "stop"
        m.video.visible = false
        m.playerHud.visible = false
        m.rowList.setFocus(true)
    else if vState = "error"
        if m.mirrorUrls <> invalid and (m.mirrorIndex + 1) < m.mirrorUrls.count()
            m.mirrorIndex = m.mirrorIndex + 1
            fallbackNode = m.video.content
            if fallbackNode <> invalid
                fallbackNode.url = m.mirrorUrls[m.mirrorIndex]
                m.playerHudStatus.text = "Failover mirror"
                startPlayback(fallbackNode)
            end if
        else
            m.playerHudStatus.text = "Playback error"
        end if
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false

    if m.video.visible
        if key = "back"
            m.video.control = "stop"
            m.video.visible = false
            m.playerHud.visible = false
            if m.inHero
                m.top.setFocus(true)
                updateHeroUi()
            else
                m.rowList.setFocus(true)
            end if
            return true
        else if key = "OK" or key = "play"
            if m.isPaused
                m.video.control = "resume"
                m.isPaused = false
                m.playerHudStatus.text = "Playing"
            else
                m.video.control = "pause"
                m.isPaused = true
                m.playerHudStatus.text = "Paused"
            end if
            return true
        end if
        return false
    end if

    if m.inHero
        if key = "right"
            m.heroFocusedBtn = 1
            updateHeroUi()
            return true
        else if key = "left"
            m.heroFocusedBtn = 0
            updateHeroUi()
            return true
        else if key = "down"
            m.inHero = false
            updateHeroUi()
            m.rowList.setFocus(true)
            return true
        else if key = "OK"
            if m.heroFocusedBtn = 0
                node = CreateObject("roSGNode", "ContentNode")
                node.id = m.heroItem.id
                node.title = m.heroItem.title
                node.url = m.heroItem.url
                node.streamFormat = m.heroItem.streamFormat
                startPlayback(node)
            else
                if m.watchlist.doesExist(m.heroItem.id)
                    m.watchlist.delete(m.heroItem.id)
                else
                    m.watchlist[m.heroItem.id] = true
                end if
                updateHeroUi()
            end if
            return true
        end if
    else
        if key = "up"
            m.inHero = true
            m.top.setFocus(true)
            updateHeroUi()
            return true
        end if
    end if

    return false
end function
