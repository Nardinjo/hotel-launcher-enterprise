package com.hle.launcher.streaming

import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityStreamingBinding
import com.hle.launcher.databinding.ItemStreamingAppBinding
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.focusGrow
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.ui.revealInOrder
import com.hle.launcher.welcome.WelcomePlan
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Streaming: the apps installed on the TV (Netflix, YouTube, local TV apps), the hotel's choice
 * first. Guests open one with OK; Home brings them back to the hotel menu.
 */
class StreamingActivity : AppCompatActivity() {
    private lateinit var binding: ActivityStreamingBinding
    private val container get() = application.container
    private val adapter = Adapter { app -> open(app) }
    private var shownPhoto: String? = null
    private var revealed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityStreamingBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        binding.icon.setImageDrawable(MenuIcon(MenuIcon.Glyph.APPS, Color.WHITE))
        binding.grid.layoutManager = GridLayoutManager(this, COLUMNS)
        binding.grid.adapter = adapter

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                val installed = withContext(Dispatchers.IO) { InstalledApps.list(this@StreamingActivity) }
                combine(container.guestConfig.config, container.credentials.credentials, container.welcomeTrigger.picked) { cfg, creds, _ -> cfg to creds?.serverUrl.orEmpty() }
                    .collect { (cfg, serverUrl) ->
                        val welcome = cfg?.welcome
                        val settings = welcome?.streaming
                        if (cfg == null || welcome == null || settings == null) {
                            finish()
                            return@collect
                        }
                        val language = WelcomePlan.language(welcome.languages, container.welcomeTrigger.languageFor(WelcomePlan.stayKey(cfg.guest)), cfg.guest?.language, Locale.getDefault().toLanguageTag())
                        binding.title.text = WelcomePlan.label(welcome, language, "streaming")
                        val apps = StreamingPlan.apps(settings, installed, packageName)
                        adapter.update(apps)
                        binding.empty.visibility = if (apps.isEmpty()) View.VISIBLE else View.GONE
                        showPhoto(WelcomePlan.absolute(serverUrl, welcome.photoUrl))
                        if (currentFocus == null && apps.isNotEmpty()) binding.grid.post { binding.grid.getChildAt(0)?.requestFocus() }
                        if (!revealed) {
                            revealed = true
                            revealInOrder(listOf(binding.header, binding.grid))
                        }
                    }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
    }

    private fun open(app: InstalledApp) {
        if (container.deviceControls.launchApp(app.packageName)) container.usage.appOpened(app.packageName, app.label)
        else Toast.makeText(this, getString(R.string.app_cannot_open, app.label), Toast.LENGTH_SHORT).show()
    }

    private fun showPhoto(url: String?) {
        if (url == shownPhoto) return
        shownPhoto = url
        if (url == null) return
        lifecycleScope.launch {
            val file = container.welcomeImages.file(url)
            val metrics = resources.displayMetrics
            binding.photo.setImageBitmap(file?.let { container.wallpaperLoader.decode(it, metrics.widthPixels / 2, metrics.heightPixels / 2) })
        }
    }

    private class Adapter(private val onOpen: (InstalledApp) -> Unit) : RecyclerView.Adapter<Adapter.Holder>() {
        private var apps: List<InstalledApp> = emptyList()

        class Holder(val binding: ItemStreamingAppBinding) : RecyclerView.ViewHolder(binding.root)

        // A short list that changes only when apps are installed or the hotel changes its choice.
        @SuppressLint("NotifyDataSetChanged")
        fun update(next: List<InstalledApp>) {
            if (next == apps) return
            apps = next
            notifyDataSetChanged()
        }

        override fun getItemCount() = apps.size

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
            val binding = ItemStreamingAppBinding.inflate(LayoutInflater.from(parent.context), parent, false)
            binding.root.clipToOutline = true
            binding.root.focusGrow(1.06f)
            return Holder(binding)
        }

        override fun onBindViewHolder(holder: Holder, position: Int) {
            val app = apps[position]
            val b = holder.binding
            val pm = b.root.context.packageManager
            val banner = try {
                pm.getApplicationBanner(app.packageName)
            } catch (missing: PackageManager.NameNotFoundException) {
                null
            }
            b.banner.setImageDrawable(banner)
            b.banner.visibility = if (banner != null) View.VISIBLE else View.GONE
            b.plain.visibility = if (banner != null) View.GONE else View.VISIBLE
            b.label.text = app.label
            b.icon.setImageDrawable(
                try {
                    pm.getApplicationIcon(app.packageName)
                } catch (missing: PackageManager.NameNotFoundException) {
                    null
                },
            )
            b.root.contentDescription = app.label
            b.root.setOnClickListener { onOpen(app) }
        }
    }

    private companion object {
        const val COLUMNS = 4
    }
}
