package com.hle.launcher.launcher

import android.content.Intent
import android.os.Bundle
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
import com.hle.launcher.network.ServerStatus
import com.hle.launcher.settings.ServerSettingsActivity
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
            }
        }
    }

    override fun onStart() {
        super.onStart()
        // Foreground start is always allowed; this also revives the service if the system stopped it.
        FleetService.start(this)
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
