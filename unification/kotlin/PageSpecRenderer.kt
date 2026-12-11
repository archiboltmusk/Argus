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

    data class Notice(
        val id: String,
        val title: String,
        val message: String
    ) : PageSectionNode()
}

data class PageSpecModel(
    val pageId: String,
    val title: String,
    val sizeClass: ArgusSizeClass,
    val safeInset: SafeInsetSpec,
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
            }
        }
    }
}
