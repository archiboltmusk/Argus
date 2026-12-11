package app.argus.unification.renderer

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.text.font.FontWeight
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
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(
                                if (isTv) ArgusGeneratedTokens.Layout.heroHeightTV
                                else ArgusGeneratedTokens.Layout.heroHeightCompact
                            )
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(
                                1.dp,
                                ArgusGeneratedTokens.Colors.borderSubtle,
                                RoundedCornerShape(ArgusGeneratedTokens.Layout.glassCornerRadius)
                            )
                            .focusRequester(initialHeroFocus)
                            .clickable { onAction("player", section.id) }
                            .padding(24.dp)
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
                        // focusRestorer() preserves row focus without manual directional overrides
                        LazyRow(
                            modifier = Modifier.focusRestorer(),
                            horizontalArrangement = Arrangement.spacedBy(
                                if (isTv) ArgusGeneratedTokens.Layout.cardSpacingTV
                                else ArgusGeneratedTokens.Layout.cardSpacingTouch
                            )
                        ) {
                            items(section.items, key = { it.id }) { card ->
                                val width = if (isTv) ArgusGeneratedTokens.Layout.posterWidthTV
                                else ArgusGeneratedTokens.Layout.posterWidthCompact
                                val radius = if (isTv) ArgusGeneratedTokens.Layout.posterCornerRadiusTV
                                else ArgusGeneratedTokens.Layout.posterCornerRadiusTouch

                                Column(
                                    modifier = Modifier
                                        .width(width)
                                        .clip(RoundedCornerShape(radius))
                                        .background(ArgusGeneratedTokens.Colors.bgSurface)
                                        .border(
                                            1.dp,
                                            ArgusGeneratedTokens.Colors.borderSubtle,
                                            RoundedCornerShape(radius)
                                        )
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
                                        maxLines = 2
                                    )
                                    card.subtitle?.let { sub ->
                                        Text(
                                            text = sub,
                                            color = ArgusGeneratedTokens.Colors.textSecondary,
                                            fontSize = if (isTv) ArgusGeneratedTokens.Typography.captionMetaTv
                                            else ArgusGeneratedTokens.Typography.captionMetaTouch,
                                            maxLines = 1
                                        )
                                    }
                                }
                            }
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

                is PageSectionNode.Grid,
                is PageSectionNode.DetailHeader,
                is PageSectionNode.TrackList,
                is PageSectionNode.ReaderCanvas,
                is PageSectionNode.PlayerSurface,
                is PageSectionNode.DownloadQueue,
                is PageSectionNode.ProfileGrid,
                is PageSectionNode.SettingsGroup,
                is PageSectionNode.DevicePairCard -> {
                    val label = when (section) {
                        is PageSectionNode.Grid -> section.title
                        is PageSectionNode.DetailHeader -> section.title
                        is PageSectionNode.TrackList -> section.title
                        is PageSectionNode.ReaderCanvas -> "${section.title} · ${section.chapterLabel}"
                        is PageSectionNode.PlayerSurface -> "${section.title} · ${section.engineLabel}"
                        is PageSectionNode.DownloadQueue -> "Downloads (${section.usedGb} / ${section.quotaGb} GB)"
                        is PageSectionNode.ProfileGrid -> "Profiles (${section.activeProfileId})"
                        is PageSectionNode.SettingsGroup -> section.title
                        is PageSectionNode.DevicePairCard -> "${section.title} (${section.pairCode})"
                        else -> spec.title
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(ArgusGeneratedTokens.Layout.posterCornerRadiusTouch))
                            .background(ArgusGeneratedTokens.Colors.bgSurface)
                            .border(1.dp, ArgusGeneratedTokens.Colors.borderSubtle, RoundedCornerShape(ArgusGeneratedTokens.Layout.posterCornerRadiusTouch))
                            .padding(16.dp)
                    ) {
                        Text(text = label, color = ArgusGeneratedTokens.Colors.textPrimary, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}
