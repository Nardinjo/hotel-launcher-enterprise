package com.hle.launcher.fleet

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.util.Log
import java.net.Inet4Address
import java.net.InetAddress
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow

/** The network the TV uses now and its address there; both null while it has none. */
data class NetworkSnapshot(val network: String?, val ipAddress: String?) {
    companion object {
        val NONE = NetworkSnapshot(null, null)

        /** The TV's IPv4 address on the hotel network, from the addresses of its network link. */
        fun ipv4(addresses: List<InetAddress>): String? =
            addresses.firstOrNull { it is Inet4Address && !it.isLoopbackAddress && !it.isLinkLocalAddress }?.hostAddress

        /**
         * Whether connections opened before [next] should be made again: the TV is on a network and
         * it is another one, or it has another address there, or it was off the network in between.
         * Connections made from the old address do not survive, and may hang instead of failing.
         */
        fun isMove(previous: NetworkSnapshot, next: NetworkSnapshot): Boolean =
            next.ipAddress != null && next != previous
    }
}

/**
 * Follows the TV's network and address. Hotel routers hand out addresses (DHCP) and may give a TV
 * another one after a reboot, a router restart or when the lease runs out. The server knows the TV
 * by its id and secret, not by its address, so nothing has to be set up again: the TV only has to
 * reconnect from its new address and report it, which [moves] tells it to do.
 */
class NetworkWatcher(context: Context) {
    private val connectivity = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val _snapshot = MutableStateFlow(NetworkSnapshot.NONE)
    val snapshot: StateFlow<NetworkSnapshot> = _snapshot.asStateFlow()

    /** Emits the new address each time the TV moves (see [NetworkSnapshot.isMove]); not on collection. */
    val moves: Flow<String> = flow {
        var previous: NetworkSnapshot? = null
        snapshot.collect { next ->
            val before = previous
            previous = next
            if (before != null && NetworkSnapshot.isMove(before, next)) emit(next.ipAddress!!)
        }
    }

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            update(network, connectivity?.getLinkProperties(network))
        }

        override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
            update(network, linkProperties)
        }

        override fun onLost(network: Network) {
            if (_snapshot.value.network == network.toString()) _snapshot.value = NetworkSnapshot.NONE
        }
    }

    fun start() {
        val manager = connectivity ?: return
        runCatching { manager.registerDefaultNetworkCallback(callback) }
            .onFailure { Log.w(TAG, "Cannot follow network changes", it) }
    }

    private fun update(network: Network, properties: LinkProperties?) {
        val ip = properties?.linkAddresses?.map { it.address }?.let(NetworkSnapshot::ipv4)
        val next = NetworkSnapshot(network.toString(), ip)
        val previous = _snapshot.value
        if (next == previous) return
        if (previous.ipAddress != null && ip != null && previous.ipAddress != ip) Log.i(TAG, "Network address changed: ${previous.ipAddress} -> $ip")
        _snapshot.value = next
    }

    private companion object {
        const val TAG = "NetworkWatcher"
    }
}
