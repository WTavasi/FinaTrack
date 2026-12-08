//
//  Account.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 18/06/2025.
//

//Foundation gives access to core frameworks that Swift provides
import Foundation

 //I created the Account structure to represent financial account belonging to the user.
 //It basically holds account information like the account name, balance, and transaction history list.

struct Account {
    
    //Each of these are initialised as variables as the properties change between accounts
    var name: String
    var balance: Double
    var transactions: [String] = []
}
