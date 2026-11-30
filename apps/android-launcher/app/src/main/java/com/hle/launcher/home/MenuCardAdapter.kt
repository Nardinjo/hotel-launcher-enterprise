package com.hle.launcher.home

import android.annotation.SuppressLint
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.hle.launcher.R
import com.hle.launcher.databinding.ItemMenuCardBinding
import com.hle.launcher.databinding.ItemPhotoTileBinding
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.focusGrow

/**
 * The guest menu's cards: small bronze cards, or large photo tiles when the theme's layout is
 * "photo tiles". Cards keep their identity across updates, so the focus stays put.
 */
class MenuCardAdapter(
    private val onOpen: (MenuEntry) -> Unit,
    /** Loads a card's photo into the view at the card's size, or hides it when null. */
    private val loadPhoto: (ImageView, String?, Boolean) -> Unit,
    /** A card gained (true) or lost (false) the focus. */
    private val onFocus: (MenuEntry, Boolean) -> Unit = { _, _ -> },
) : ListAdapter<MenuEntry, MenuCardAdapter.Holder>(DIFF) {
    /** The views both card styles share (same ids in item_menu_card.xml and item_photo_tile.xml). */
    class Holder(
        root: View,
        val photo: ImageView,
        val photoScrim: View,
        val icon: ImageView,
        val title: TextView,
        val subtitle: TextView,
        /** Large icon of a photo tile without a photo; null on small cards. */
        val bigIcon: ImageView?,
    ) : RecyclerView.ViewHolder(root) {
        var entry: MenuEntry? = null
        var icons: List<MenuIcon> = emptyList()
    }

    /** Large photo tiles instead of small cards. */
    var photoTiles: Boolean = false
        @SuppressLint("NotifyDataSetChanged")
        set(value) {
            if (field == value) return
            field = value
            notifyDataSetChanged()
        }

    init {
        setHasStableIds(true)
    }

    override fun getItemId(position: Int): Long = getItem(position).id.hashCode().toLong()

    override fun getItemViewType(position: Int): Int = if (photoTiles) TYPE_PHOTO_TILE else TYPE_CARD

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val inflater = LayoutInflater.from(parent.context)
        val holder = if (viewType == TYPE_PHOTO_TILE) {
            val b = ItemPhotoTileBinding.inflate(inflater, parent, false)
            Holder(b.root, b.photo, b.photoScrim, b.icon, b.title, b.subtitle, b.bigIcon)
        } else {
            val b = ItemMenuCardBinding.inflate(inflater, parent, false)
            Holder(b.root, b.photo, b.photoScrim, b.icon, b.title, b.subtitle, null)
        }
        holder.itemView.clipToOutline = true
        Luxury.medium(holder.title)
        Luxury.light(holder.subtitle)
        holder.itemView.focusGrow(scale = if (viewType == TYPE_PHOTO_TILE) 1.06f else 1.08f) { focused ->
            paint(holder, focused)
            holder.entry?.let { onFocus(it, focused) }
        }
        return holder
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val entry = getItem(position)
        holder.entry = entry
        holder.title.text = entry.title
        holder.subtitle.text = entry.subtitle
        holder.subtitle.visibility = if (entry.subtitle.isNullOrBlank()) View.GONE else View.VISIBLE
        val gold = ContextCompat.getColor(holder.itemView.context, R.color.gold_light)
        val small = MenuIcon(entry.glyph, gold).also { holder.icon.setImageDrawable(it) }
        val hasPhoto = entry.imageUrl != null
        val big = holder.bigIcon?.let { view ->
            view.visibility = if (hasPhoto) View.GONE else View.VISIBLE
            MenuIcon(entry.glyph, gold).also { view.setImageDrawable(it) }
        }
        holder.icons = listOfNotNull(small, big)
        holder.itemView.contentDescription = listOfNotNull(entry.title, entry.subtitle).joinToString(", ")
        holder.photoScrim.visibility = if (hasPhoto) View.VISIBLE else View.GONE
        loadPhoto(holder.photo, entry.imageUrl, holder.bigIcon != null)
        holder.itemView.setOnClickListener { onOpen(entry) }
        paint(holder, holder.itemView.hasFocus() || holder.itemView.isFocused)
    }

    /** Dark text and icon on the gold of a focused card; light ones otherwise, and always over a photo. */
    private fun paint(holder: Holder, focused: Boolean) {
        val context = holder.itemView.context
        val onGold = focused && holder.entry?.imageUrl == null
        holder.title.setTextColor(ContextCompat.getColor(context, if (onGold) R.color.ink else R.color.ivory))
        holder.subtitle.setTextColor(ContextCompat.getColor(context, if (onGold) R.color.ink_soft else R.color.text_soft))
        holder.icons.forEach { it.setColor(ContextCompat.getColor(context, if (onGold) R.color.ink else R.color.gold_light)) }
    }

    private companion object {
        const val TYPE_CARD = 0
        const val TYPE_PHOTO_TILE = 1
        val DIFF = object : DiffUtil.ItemCallback<MenuEntry>() {
            override fun areItemsTheSame(a: MenuEntry, b: MenuEntry) = a.id == b.id
            override fun areContentsTheSame(a: MenuEntry, b: MenuEntry) = a == b
        }
    }
}
