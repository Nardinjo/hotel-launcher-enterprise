package com.hle.launcher.home

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import androidx.core.content.ContextCompat
import com.hle.launcher.R
import com.hle.launcher.databinding.ItemMenuCardBinding
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.focusGrow

/** The guest menu's cards. Cards keep their identity across updates, so the focus stays put. */
class MenuCardAdapter(
    private val onOpen: (MenuEntry) -> Unit,
    /** Loads a card's photo into the view, or hides it when null. */
    private val loadPhoto: (ImageView, String?) -> Unit,
    /** A card gained (true) or lost (false) the focus. */
    private val onFocus: (MenuEntry, Boolean) -> Unit = { _, _ -> },
) : ListAdapter<MenuEntry, MenuCardAdapter.Holder>(DIFF) {
    class Holder(val binding: ItemMenuCardBinding) : RecyclerView.ViewHolder(binding.root) {
        var entry: MenuEntry? = null
    }

    init {
        setHasStableIds(true)
    }

    override fun getItemId(position: Int): Long = getItem(position).id.hashCode().toLong()

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val binding = ItemMenuCardBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        binding.root.clipToOutline = true
        Luxury.medium(binding.title)
        Luxury.light(binding.subtitle)
        val holder = Holder(binding)
        binding.root.focusGrow(scale = 1.06f) { focused -> holder.entry?.let { onFocus(it, focused) } }
        return holder
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val entry = getItem(position)
        val b = holder.binding
        holder.entry = entry
        b.title.text = entry.title
        b.subtitle.text = entry.subtitle
        b.subtitle.visibility = if (entry.subtitle.isNullOrBlank()) View.GONE else View.VISIBLE
        b.icon.setImageDrawable(MenuIcon(entry.glyph, ContextCompat.getColor(b.root.context, R.color.gold_light)))
        b.root.contentDescription = listOfNotNull(entry.title, entry.subtitle).joinToString(", ")
        val hasPhoto = entry.imageUrl != null
        b.photoScrim.visibility = if (hasPhoto) View.VISIBLE else View.GONE
        loadPhoto(b.photo, entry.imageUrl)
        b.root.setOnClickListener { onOpen(entry) }
    }

    private companion object {
        val DIFF = object : DiffUtil.ItemCallback<MenuEntry>() {
            override fun areItemsTheSame(a: MenuEntry, b: MenuEntry) = a.id == b.id
            override fun areContentsTheSame(a: MenuEntry, b: MenuEntry) = a == b
        }
    }
}
