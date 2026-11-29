package com.hle.launcher.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** Small key/value store for launcher configuration that must survive reboots and app updates. */
@Entity(tableName = "config")
data class ConfigEntry(
    @PrimaryKey val key: String,
    val value: String,
    val updatedAt: Long,
)

@Dao
interface ConfigDao {
    @Query("SELECT value FROM config WHERE `key` = :key")
    fun observe(key: String): Flow<String?>

    @Query("SELECT value FROM config WHERE `key` = :key")
    suspend fun get(key: String): String?

    @Upsert
    suspend fun put(entry: ConfigEntry)

    @Query("DELETE FROM config WHERE `key` = :key")
    suspend fun delete(key: String)
}

@Database(entities = [ConfigEntry::class], version = 1, exportSchema = true)
abstract class AppDatabase : RoomDatabase() {
    abstract fun configDao(): ConfigDao

    companion object {
        fun build(context: Context): AppDatabase =
            Room.databaseBuilder(context.applicationContext, AppDatabase::class.java, "hotel-launcher.db").build()
    }
}
