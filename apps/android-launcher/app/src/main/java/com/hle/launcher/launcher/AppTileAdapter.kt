package com.hle.launcher.launcher

import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.hle.launcher.databinding.ItemAppBinding

/** An app on the home screen; `icon` is the one set in the dashboard, else Android's own is used. */
data class HomeTile(val packageName: String, val label: String, val icon: Bitmap?)

class AppTileAdapter(private val onLaunch: (HomeTile) -> Unit) : RecyclerView.Adapter<AppTileAdapter.Holder>() {
    private var tiles: List<HomeTile> = emptyList()

    class Holder(val binding: ItemAppBinding) : RecyclerView.ViewHolder(binding.root)

    // A handful of tiles that change only when the hotel's apps do.
    @SuppressLint("NotifyDataSetChanged")
    fun update(tiles: List<HomeTile>) {
        this.tiles = tiles
        notifyDataSetChanged()
    }

    override fun getItemCount() = tiles.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) = Holder(ItemAppBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val tile = tiles[position]
        holder.binding.label.text = tile.label
        holder.binding.root.contentDescription = tile.label
        if (tile.icon != null) {
            holder.binding.icon.setImageBitmap(tile.icon)
        } else {
            val pm = holder.binding.root.context.packageManager
            holder.binding.icon.setImageDrawable(
                try {
                    pm.getApplicationIcon(tile.packageName)
                } catch (missing: PackageManager.NameNotFoundException) {
                    null
                },
            )
        }
        holder.binding.root.setOnClickListener { onLaunch(tile) }
    }
}
