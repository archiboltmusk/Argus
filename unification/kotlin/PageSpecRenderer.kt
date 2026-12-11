package app.argus.unification.renderer

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.argus.unification.tokens.ArgusGeneratedTokens

enum class ArgusSizeClass { COMPACT, MEDIUM, EXPANDED, TEN_FOOT }

data class SafeInsetSpec(val top: Int, val bottom: Int, val left: Int, val right: Int)

data class MediaCardNode(
    val id: String,
    val title: String,
    val subtitle: String? = null,
    val aspect: String = "poster_2x3",
    val progressRatio: Float? = null,
    val actionRoute: String = "detail"
)

sealed class PageSectionNode {
    data class Hero(
        val id: String,
        val title: String,
        val subtitle: String,
        val primaryCta: String
    ) : PageSectionNode()

    data class Rail(
        val id: String,
        val title: String,
        val items: List<MediaCardNode>
    ) : PageSectionNode()

    data class Grid(
        val id: String,
        val title: String,
        val items: List<MediaCardNode>
    ) : PageSectionNode()

    data class DetailHeader(
        val id: String,
        val title: String,
        val metaLine: String,
        val synopsis: String,
        val primaryCta: String
    ) : PageSectionNode()

    data class TrackList(
        val id: String,
        val title: String,
        val trackTitles: List<String>
    ) : PageSectionNode()

    data class ReaderCanvas(
        val id: String,
        val title: String,
        val chapterLabel: String,
        val toneMode: String,
        val preloadPercent: Int
    ) : PageSectionNode()

    data class PlayerSurface(
        val id: String,
        val title: String,
        val engineLabel: String,
        val subOffsetMs: Int,
        val introSkipReady: Boolean
    ) : PageSectionNode()

    data class DownloadQueue(
        val id: String,
        val usedGb: Float,
        val quotaGb: Float,
        val items: List<MediaCardNode>
    ) : PageSectionNode()

    data class ProfileGrid(
        val id: String,
        val activeProfileId: String,
        val items: List<MediaCardNode>
    ) : PageSectionNode()

    data class SettingsGroup(
        val id: String,
        val title: String,
        val rows: List<Pair<String, String>>
    ) : PageSectionNode()

    data class DevicePairCard(
        val id: String,
        val title: String,
        val pairCode: String,
        val lanHost: String
    ) : PageSectionNode()

    data class Notice(
        val id: String,
        val title: String,
        val message: String
    ) : PageSectionNode()
}

data class NavItemNode(val pageId: String, val label: String, val icon: String, val primaryBar: Boolean)

data class PageSpecModel(
    val pageId: String,
    val title: String,
    val sizeClass: ArgusSizeClass,
    val safeInset: SafeInsetSpec,
    val navItems: List<NavItemNode> = emptyList(),
    val sections: List<PageSectionNode>
)

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun ArgusPageSpecScreen(
    spec: PageSpecModel,
    onAction: (route: String, itemId: String) -> Unit
) {
    val initialHeroFocus = remember { FocusRequester() }
    val isTv = spec.sizeClass == ArgusSizeClass.TEN_FOOT
    val isExpanded = spec.sizeClass == ArgusSizeClass.EXPANDED

    LaunchedEffect(spec.pageId, isTv) {
        if (isTv) {
            runCatching { initialHeroFocus.requestFocus() }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ArgusGeneratedTokens.Colors.bgCanvas)
            .padding(
                start = spec.safeInset.left.dp,
                end = spec.safeInset.right.dp,
                top = spec.safeInset.top.dp,
                bottom = spec.safeInset.bottom.dp
            ),
        verticalArrangement = Arrangement.spacedBy(
            if (isTv) ArgusGeneratedTokens.Layout.sectionSpacingTV
            else ArgusGeneratedTokens.Layout.sectionSpacingTouch
        )
    ) {
        items(spec.sections, key = { section ->
            when (section) {
                is PageSectionNode.Hero -> section.id
                is PageSectionNode.Rail -> section.id
                is PageSectionNode.Grid -> section.id
                is PageSectionNode.DetailHeader -> section.id
                is PageSectionNode.TrackList -> section.id
                is PageSectionNode.ReaderCanvas -> section.id
                is PageSectionNode.PlayerSurface -> section.id
                is PageSectionNode.DownloadQueue -> section.id
                is PageSectionNode.ProfileGrid -> section.id
                is PageSectionNode.SettingsGroup -> section.id
                is PageSectionNode.DevicePairCard -> section.id
                is PageSectionNode.Notice -> section.id
            }
        }) { section ->
            when (section) {
                is PageSectionNode.Hero -> {
                    var focused by remember { mutableStateOf(false) }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(
                                when {
                                    isTv -> ArgusGeneratedTokens.Layout.heroHeightTV
                                    isExpanded -> ArgusGeneratedTokens.Layout.heroHeightExpanded
                                    else -> ArgusGeneratedTokens.Layout.heroHeightCompact
                                }
                            )
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(
                                if (focused) ArgusGeneratedTokens.Layout.tvFocusBorderWidth else 1.dp,
                                if (focused) ArgusGeneratedTokens.Colors.focusRing else ArgusGeneratedTokens.Colors.borderGlass,
                                RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius)
                            )
                            .focusRequester(initialHeroFocus)
                            .onFocusChanged { focused = it.isFocused }
                            .focusable()
                            .clickable { onAction("player", section.id) }
                            .padding(24.dp),
                        contentAlignment = Alignment.BottomStart
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                text = section.title,
                                color = ArgusGeneratedTokens.Colors.textPrimary,
                                fontSize = if (isTv) ArgusGeneratedTokens.Typography.displayHeroTv
                                else ArgusGeneratedTokens.Typography.displayHeroTouch,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                text = section.subtitle,
                                color = ArgusGeneratedTokens.Colors.textSecondary,
                                fontSize = if (isTv) ArgusGeneratedTokens.Typography.bodyPrimaryTv
                                else ArgusGeneratedTokens.Typography.bodyPrimaryTouch
                            )
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(ArgusGeneratedTokens.Colors.accentWhite)
                                    .padding(horizontal = 18.dp, vertical = 8.dp)
                            ) {
                                Text(
                                    text = section.primaryCta,
                                    color = ArgusGeneratedTokens.Colors.bgCanvas,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }

                is PageSectionNode.Rail -> {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(
                            text = section.title,
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleSectionTv
                            else ArgusGeneratedTokens.Typography.titleSectionTouch,
                            fontWeight = FontWeight.Bold
                        )
                        LazyRow(
                            modifier = Modifier.focusRestorer(),
                            horizontalArrangement = Arrangement.spacedBy(
                                if (isTv) ArgusGeneratedTokens.Layout.cardSpacingTV
                                else ArgusGeneratedTokens.Layout.cardSpacingTouch
                            )
                        ) {
                            items(section.items, key = { it.id }) { card ->
                                PageSpecMediaCard(card = card, isTv = isTv, onAction = onAction)
                            }
                        }
                    }
                }

                is PageSectionNode.Grid -> {
                    val columns = when {
                        isTv -> 5
                        isExpanded -> 4
                        else -> 2
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(
                            text = section.title,
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleSectionTv
                            else ArgusGeneratedTokens.Typography.titleSectionTouch,
                            fontWeight = FontWeight.Bold
                        )
                        section.items.chunked(columns).forEach { rowItems ->
                            Row(
                                modifier = Modifier.fillMaxWidth().focusRestorer(),
                                horizontalArrangement = Arrangement.spacedBy(
                                    if (isTv) ArgusGeneratedTokens.Layout.cardSpacingTV
                                    else ArgusGeneratedTokens.Layout.cardSpacingTouch
                                )
                            ) {
                                rowItems.forEach { card ->
                                    Box(modifier = Modifier.weight(1f)) {
                                        PageSpecMediaCard(card = card, isTv = isTv, fillWidth = true, onAction = onAction)
                                    }
                                }
                                repeat(columns - rowItems.size) {
                                    Spacer(modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }

                is PageSectionNode.DetailHeader -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderGlass, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = section.title,
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.displayHeroTv
                            else ArgusGeneratedTokens.Typography.titlePageTouch,
                            fontWeight = FontWeight.ExtraBold
                        )
                        Text(
                            text = section.metaLine,
                            color = ArgusGeneratedTokens.Colors.accentBrand,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.captionMetaTv
                            else ArgusGeneratedTokens.Typography.captionMetaTouch,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = section.synopsis,
                            color = ArgusGeneratedTokens.Colors.textSecondary,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.bodyPrimaryTv
                            else ArgusGeneratedTokens.Typography.bodyPrimaryTouch
                        )
                        Box(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(ArgusGeneratedTokens.Colors.accentWhite)
                                .clickable { onAction("player", section.id) }
                                .padding(horizontal = 20.dp, vertical = 10.dp)
                        ) {
                            Text(
                                text = section.primaryCta,
                                color = ArgusGeneratedTokens.Colors.bgCanvas,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }

                is PageSectionNode.TrackList -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderSubtle, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = section.title,
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleSectionTv
                            else ArgusGeneratedTokens.Typography.titleSectionTouch,
                            fontWeight = FontWeight.Bold
                        )
                        section.trackTitles.forEachIndexed { idx, track ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(ArgusGeneratedTokens.Colors.bgElevated)
                                    .clickable { onAction("player", "${section.id}:$idx") }
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "${idx + 1}. $track",
                                    color = ArgusGeneratedTokens.Colors.textPrimary,
                                    fontSize = if (isTv) ArgusGeneratedTokens.Typography.bodyPrimaryTv
                                    else ArgusGeneratedTokens.Typography.bodyPrimaryTouch
                                )
                                Text(
                                    text = "FLAC",
                                    color = ArgusGeneratedTokens.Colors.accentBrand,
                                    fontSize = if (isTv) ArgusGeneratedTokens.Typography.badgeLabelTv
                                    else ArgusGeneratedTokens.Typography.badgeLabelTouch,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }

                is PageSectionNode.ReaderCanvas -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderGlass, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = section.title,
                                color = ArgusGeneratedTokens.Colors.textPrimary,
                                fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleSectionTv
                                else ArgusGeneratedTokens.Typography.titleSectionTouch,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = section.toneMode.uppercase(),
                                color = ArgusGeneratedTokens.Colors.accentBrand,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Text(
                            text = "${section.chapterLabel} · Preloaded ${section.preloadPercent}%",
                            color = ArgusGeneratedTokens.Colors.textSecondary
                        )
                        LinearProgressIndicator(
                            progress = { (section.preloadPercent / 100f).coerceIn(0f, 1f) },
                            color = ArgusGeneratedTokens.Colors.accentBrand,
                            trackColor = ArgusGeneratedTokens.Colors.bgElevated,
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape)
                        )
                    }
                }

                is PageSectionNode.PlayerSurface -> {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderGlass, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .clickable { onAction("player", section.id) }
                            .padding(20.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = section.title,
                                color = ArgusGeneratedTokens.Colors.textPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleSectionTv
                                else ArgusGeneratedTokens.Typography.titleSectionTouch
                            )
                            Text(
                                text = "${section.engineLabel} · Sub Offset ${section.subOffsetMs}ms",
                                color = ArgusGeneratedTokens.Colors.textSecondary
                            )
                        }
                        if (section.introSkipReady) {
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(ArgusGeneratedTokens.Colors.accentAmber)
                                    .padding(horizontal = 14.dp, vertical = 6.dp)
                            ) {
                                Text(
                                    text = "Skip Intro",
                                    color = ArgusGeneratedTokens.Colors.bgCanvas,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }

                is PageSectionNode.DownloadQueue -> {
                    val ratio = if (section.quotaGb > 0f) (section.usedGb / section.quotaGb).coerceIn(0f, 1f) else 0f
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderSubtle, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "Offline Downloads",
                                color = ArgusGeneratedTokens.Colors.textPrimary,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "${section.usedGb} / ${section.quotaGb} GB",
                                color = ArgusGeneratedTokens.Colors.textSecondary
                            )
                        }
                        LinearProgressIndicator(
                            progress = { ratio },
                            color = ArgusGeneratedTokens.Colors.accentBrand,
                            trackColor = ArgusGeneratedTokens.Colors.bgElevated,
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape)
                        )
                        section.items.forEach { item ->
                            PageSpecMediaCard(card = item, isTv = isTv, fillWidth = true, onAction = onAction)
                        }
                    }
                }

                is PageSectionNode.ProfileGrid -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderSubtle, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Text(
                            text = "Profiles (Active: ${section.activeProfileId})",
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontWeight = FontWeight.Bold
                        )
                        LazyRow(
                            modifier = Modifier.focusRestorer(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            items(section.items, key = { it.id }) { card ->
                                PageSpecMediaCard(card = card, isTv = isTv, onAction = onAction)
                            }
                        }
                    }
                }

                is PageSectionNode.SettingsGroup -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderSubtle, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = section.title,
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontWeight = FontWeight.Bold,
                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleSectionTv
                            else ArgusGeneratedTokens.Typography.titleSectionTouch
                        )
                        section.rows.forEach { (label, value) ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(ArgusGeneratedTokens.Colors.bgElevated)
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(text = label, color = ArgusGeneratedTokens.Colors.textPrimary)
                                Text(text = value, color = ArgusGeneratedTokens.Colors.accentBrand, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }

                is PageSectionNode.DevicePairCard -> {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderGlass, RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .padding(20.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = section.title,
                                color = ArgusGeneratedTokens.Colors.textPrimary,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "LAN Host: ${section.lanHost}",
                                color = ArgusGeneratedTokens.Colors.textSecondary
                            )
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(ArgusGeneratedTokens.Colors.bgElevated)
                                .border(1.dp, ArgusGeneratedTokens.Colors.accentBrand, RoundedCornerShape(10.dp))
                                .padding(horizontal = 16.dp, vertical = 8.dp)
                        ) {
                            Text(
                                text = section.pairCode,
                                color = ArgusGeneratedTokens.Colors.accentWhite,
                                fontWeight = FontWeight.ExtraBold
                            )
                        }
                    }
                }

                is PageSectionNode.Notice -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.posterCornerRadiusTouch))
                            .background(ArgusGeneratedTokens.Colors.bgElevated)
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = section.title,
                            color = ArgusGeneratedTokens.Colors.textPrimary,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = section.message,
                            color = ArgusGeneratedTokens.Colors.textSecondary
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun PageSpecMediaCard(
    card: MediaCardNode,
    isTv: Boolean,
    fillWidth: Boolean = false,
    onAction: (route: String, itemId: String) -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    val width = if (isTv) ArgusGeneratedTokens.Layout.posterWidthTV
    else ArgusGeneratedTokens.Layout.posterWidthCompact
    val radius = if (isTv) ArgusGeneratedTokens.Layout.posterCornerRadiusTV
    else ArgusGeneratedTokens.Layout.posterCornerRadiusTouch

    Column(
        modifier = (if (fillWidth) Modifier.fillMaxWidth() else Modifier.width(width))
            .clip(RoundedCornerShape(radius))
            .background(ArgusGeneratedTokens.Colors.bgSurface)
            .border(
                if (focused) ArgusGeneratedTokens.Layout.tvFocusBorderWidth else 1.dp,
                if (focused) ArgusGeneratedTokens.Colors.focusRing else ArgusGeneratedTokens.Colors.borderSubtle,
                RoundedCornerShape(radius)
            )
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .clickable { onAction(card.actionRoute, card.id) }
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Text(
            text = card.title,
            color = ArgusGeneratedTokens.Colors.textPrimary,
            fontSize = if (isTv) ArgusGeneratedTokens.Typography.titleCardTv
            else ArgusGeneratedTokens.Typography.titleCardTouch,
            fontWeight = FontWeight.SemiBold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
        )
        card.subtitle?.let { sub ->
            Text(
                text = sub,
                color = ArgusGeneratedTokens.Colors.textSecondary,
                fontSize = if (isTv) ArgusGeneratedTokens.Typography.captionMetaTv
                else ArgusGeneratedTokens.Typography.captionMetaTouch,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        card.progressRatio?.let { ratio ->
            LinearProgressIndicator(
                progress = { ratio.coerceIn(0f, 1f) },
                color = ArgusGeneratedTokens.Colors.accentBrand,
                trackColor = ArgusGeneratedTokens.Colors.bgElevated,
                modifier = Modifier.fillMaxWidth().height(3.dp).clip(CircleShape)
            )
        }
    }
}
