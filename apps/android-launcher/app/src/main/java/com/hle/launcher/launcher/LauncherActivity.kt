package com.hle.launcher.launcher

import android.content.Intent
import android.os.Bundle
import android.text.format.DateFormat
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.R
import com.hle.launcher.databinding.ActivityLauncherBinding
import com.hle.launcher.device.DeviceInfo
import com.hle.launcher.enrollment.EnrollmentActivity
import com.hle.launcher.fleet.FleetService
import com.hle.launcher.fleet.FleetState
import com.hle.launcher.guest.GuestContent
import com.hle.launcher.network.ServerStatus
import com.hle.launcher.settings.ServerSettingsActivity
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlinx.coroutines.launch

/** Home screen. Registered as HOME so it replaces the stock TV launcher. */
class LauncherActivity : AppCompatActivity() {
    private lateinit var binding: ActivityLauncherBinding
    private val viewModel: LauncherViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityLauncherBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val device = DeviceInfo.current()
        binding.deviceInfo.text = getString(R.string.device_info, device.model, device.androidVersion, device.launcherVersion)
        binding.settingsButton.setOnClickListener {
            startActivity(Intent(this, ServerSettingsActivity::class.java))
        }
        binding.enrollButton.setOnClickListener {
            startActivity(Intent(this, EnrollmentActivity::class.java))
        }
        binding.settingsButton.requestFocus()

        // HOME activity: Back must never leave the launcher.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = Unit
        })

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { viewModel.serverStatus.collect(::render) }
                launch { viewModel.fleetState.collect(::renderFleet) }
                launch { viewModel.guestContent.collect(::renderGuest) }
                launch {
                    viewModel.logo.collect { bitmap ->
                        binding.logo.setImageBitmap(bitmap)
                        binding.logo.visibility = if (bitmap != null) View.VISIBLE else View.GONE
                        binding.hotelName.visibility = if (bitmap == null && viewModel.guestContent.value != null) View.VISIBLE else View.GONE
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        // Foreground start is always allowed; this also revives the service if the system stopped it.
        FleetService.start(this)
    }

    private fun renderGuest(content: GuestContent?) {
        binding.clock.timeZone = content?.timezone
        binding.date.timeZone = content?.timezone
        if (content == null) {
            binding.welcome.text = getString(R.string.app_name)
            binding.roomLabel.visibility = View.GONE
            binding.stayInfo.visibility = View.GONE
            binding.hotelName.visibility = View.GONE
            binding.guestGreeting.visibility = View.GONE
            return
        }
        binding.welcome.text = content.welcome
        binding.guestGreeting.text = content.guestGreeting
        binding.guestGreeting.visibility = if (content.guestGreeting != null) View.VISIBLE else View.GONE
        binding.hotelName.text = content.hotelName
        binding.hotelName.visibility = if (binding.logo.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        binding.roomLabel.text = content.roomNumber?.let { getString(R.string.room_label, it) }
        binding.roomLabel.visibility = if (content.roomNumber != null) View.VISIBLE else View.GONE
        val wifi = when {
            content.wifiSsid != null && content.wifiPassword != null -> getString(R.string.stay_wifi, content.wifiSsid, content.wifiPassword)
            content.wifiSsid != null -> getString(R.string.stay_wifi_open, content.wifiSsid)
            else -> null
        }
        val checkout = formatDeparture(content.departureDate)?.let { getString(R.string.stay_checkout_date, it, content.checkOutTime) }
            ?: getString(R.string.stay_checkout, content.checkOutTime)
        binding.stayInfo.text = listOfNotNull(wifi, checkout).joinToString("    ")
        binding.stayInfo.visibility = View.VISIBLE
        val accent = content.accentColor ?: ContextCompat.getColor(this, R.color.primary)
        binding.roomLabel.setTextColor(accent)
        binding.accentBar.setBackgroundColor(accent)
    }

    /** "4 Dec" in the TV's locale for a YYYY-MM-DD date; null when absent or malformed. */
    private fun formatDeparture(date: String?): String? {
        val parts = date?.split('-')?.mapNotNull { it.toIntOrNull() }?.takeIf { it.size == 3 } ?: return null
        val calendar = Calendar.getInstance().apply { clear(); set(parts[0], parts[1] - 1, parts[2]) }
        val locale = Locale.getDefault()
        return SimpleDateFormat(DateFormat.getBestDateTimePattern(locale, "dMMM"), locale).format(calendar.time)
    }

    private fun renderFleet(state: FleetState) {
        binding.fleetText.text = when (state) {
            is FleetState.NotEnrolled -> getString(if (state.revoked) R.string.fleet_revoked else R.string.fleet_not_enrolled)
            is FleetState.Connecting -> getString(R.string.fleet_connecting, state.hotelName)
            is FleetState.Connected ->
                if (state.status != null) getString(R.string.fleet_connected_status, state.hotelName, state.status)
                else getString(R.string.fleet_connected, state.hotelName)
            is FleetState.Disconnected -> getString(R.string.fleet_disconnected, state.hotelName, state.reason)
        }
        val needsEnrollment = state is FleetState.NotEnrolled
        val wasVisible = binding.enrollButton.visibility == View.VISIBLE
        binding.enrollButton.visibility = if (needsEnrollment) View.VISIBLE else View.GONE
        if (needsEnrollment && !wasVisible) binding.enrollButton.requestFocus()
    }

    private fun render(status: ServerStatus) {
        val (text, color) = when (status) {
            ServerStatus.NotConfigured -> getString(R.string.status_not_configured) to R.color.status_unknown
            is ServerStatus.Checking -> getString(R.string.status_checking, status.url) to R.color.status_unknown
            is ServerStatus.Online -> getString(R.string.status_online, status.url) to R.color.status_online
            is ServerStatus.Offline -> getString(R.string.status_offline, status.url) to R.color.status_offline
        }
        binding.statusText.text = text
        binding.statusDot.setColorFilter(ContextCompat.getColor(this, color))
    }
}
